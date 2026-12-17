#!/bin/bash
# #241 renderer spike on the dev card: the steps, each one SSH command through the mixer-ssh
# wrapper. RAM only: files in /dev/shm, glesgui's drop-in in /run (both gone at the next start),
# the Mesa shader cache off so nothing is written to the card. Run in WSL from the repo root:
#   bash dev/renderer-spike/onmixer.sh <step>
# Steps that change the mixer (push, mode, rec, replay, clean) need the user's yes for that step
# (mixer-ssh skill); status and fetch only read.
#   push                 the shim, the replay tool and the shader check to /dev/shm
#   mode stock|fast      glesgui restarted with the shim and that shader (never flat live:
#                        it froze the mixer; flat stays in rspike_replay, off screen)
#   status               glesgui's state and restarts, the log's last lines
#   rec                  record the next big frame (have the Overview on screen)
#   fetch <dir>          rspike.log and the recordings to the PC
#   replay <n> <args...> rspike_replay /dev/shm/rspike-rec-<n>.bin <args>
#   clean                drop-in gone, glesgui restarted stock, /dev/shm/rspike* removed
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
B=${OUT:-$repo/build/renderer-spike}
SSH="bash $repo/.claude/skills/mixer-ssh/dlz-ssh.sh"
D=/run/systemd/system/glesgui.service.d
write() { echo "mixer (write): ${2:-$1}"; DLZ_SSH_WRITE=1 $SSH run "$1"; }
read_() { echo "mixer (read): $1"; $SSH run "$1"; }

case ${1:-} in
push)
	for f in rspike_shim.so rspike_replay rspike_shadertest; do
		b64=$(base64 -w0 "$B/$f")
		sum=$(sha256sum "$B/$f" | cut -c1-64)
		write "python3 -c 'import base64,os; p=\"/dev/shm/$f\"; open(p,\"wb\").write(base64.b64decode(\"$b64\")); os.chmod(p,0o755)' && sha256sum /dev/shm/$f" \
			"/dev/shm/$f from base64 (${#b64} chars), then its sha256 (expect $sum)"
	done ;;
mode)
	case ${2:-} in stock|fast) ;; *) echo "mode stock|fast (flat live starves the mixer)" >&2; exit 2 ;; esac
	write "mkdir -p $D && printf '[Service]\\nEnvironment=LD_PRELOAD=/dev/shm/rspike_shim.so\\nEnvironment=RSPIKE_SHADER=$2\\nEnvironment=MESA_SHADER_CACHE_DISABLE=true\\n' > $D/rspike.conf && systemctl daemon-reload && systemctl restart glesgui && sleep 3 && systemctl is-active glesgui && tail -n 3 /dev/shm/rspike.log" ;;
status)
	read_ "systemctl show glesgui --property=ActiveState --property=NRestarts --property=MainPID; tail -n 5 /dev/shm/rspike.log; ls -l /dev/shm" ;;
rec)
	write "touch /dev/shm/rspike-rec.go" ;;
fetch)
	out=${2:?fetch <dir>}; mkdir -p "$out"
	$SSH get /dev/shm/rspike.log "$out/rspike.log"
	for n in 0 1 2; do $SSH get /dev/shm/rspike-rec-$n.bin "$out/rspike-rec-$n.bin" 2>/dev/null || true; done
	ls -l "$out" ;;
replay)
	n=${2:?replay <n> <args>}; shift 2
	write "MESA_SHADER_CACHE_DISABLE=true /dev/shm/rspike_replay /dev/shm/rspike-rec-$n.bin $*" ;;
clean)
	write "rm -f $D/rspike.conf && rmdir --ignore-fail-on-non-empty $D && systemctl daemon-reload && systemctl restart glesgui && sleep 3 && systemctl is-active glesgui && rm -f /dev/shm/rspike* && ls /dev/shm" ;;
*)
	sed -n '2,17p' "$0" >&2; exit 2 ;;
esac

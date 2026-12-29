---
name: mixer-ssh
description: SSH to your mixer (the DLZ Creator Modded card's running system) for read-only diagnostics - reading logs (install, boot, journal), unit states, boot timing, mounts, I/O counters, fetching files to the PC. Read-only by default and enforced by its wrapper; anything that changes state needs the user's explicit confirmation of that exact command in the current turn. Use when the user says SSH is on, gives the mixer's address, or asks to look at / fetch something on the mixer ("check the mixer", "get the install log over ssh", "what does the mixer say").
---

# mixer-ssh

Talk to the running mixer over SSH, **read-only**. The mixer is a real device in use: one wrong
write can cost the mixer or its user's data. Look, never touch, unless the user says yes to the
exact command first.

## Logs: the network log first (dev card)

A login is not free on this mixer, and logins while a start settles coincided with hangs (#81,
#136). On a dev card, read logs from its **network log** instead: the card sends its journal line by
line to the PC (`dlzmod-netlog`, turned on once with `bash dev/netlog.sh on`, a write: ask first), the
whole start from the kernel's first line, a start that hangs included, with no login.

- Listener: `powershell -NoProfile -ExecutionPolicy Bypass -File dev/netlog.ps1` as a background task
  (one per session; check `Get-NetUDPEndpoint -LocalPort 5140` first). It writes
  `build/device-logs/netlog-<date>-<time>.txt` with a `===== new start of the mixer` line before each
  start; every line starts with the uptime (`[  32.418027]`). Read the newest file from the last
  marker on; never print the whole file.
- `bash dev/netlog.sh status` / `off`; `off` when the dev card leaves home or the PC changes.
- SSH stays for what the log cannot give: a file (`get`: update reports, DLZDATA logs), a state
  question, turning the log on or off.
- **No login while a start settles**: not before 30 s after its screen is up (glesgui's "Context
  renderer string" in the network log, at 25-33 s with #140; its "Client connected." when that line
  was lost), not in the first 300 s of a start whose
  screen does not come (a stall: read the network log instead), and without a network log not
  before 30 s after the user says the screen is up (that one is a rule for you: the wrapper
  cannot see the start). Wait for the user to say it is up, then one login with all reads in it. The wrapper refuses `run` and `get` by the newest network log (exit 4); `DLZ_SSH_EARLY=1` only
  when the user agrees to an earlier login. The guard cannot see a start whose first lines have not
  arrived yet (before Wi-Fi, ~15-25 s; the log still shows the previous start), so the rule stands
  without it. In a worktree the log is in the main checkout: `DLZ_NETLOG_DIR=<repo>/build/device-logs`.

## Connect

Everything runs from WSL distro **Ubuntu** through `dlz-ssh.sh` (next to this file), from the repo
root, with `MSYS_NO_PATHCONV=1` in Git Bash:

```bash
W="MSYS_NO_PATHCONV=1 wsl -d Ubuntu -e bash .claude/skills/mixer-ssh/dlz-ssh.sh"
$W show                                    # stored address? key or password this session?
$W host <ip or name>                       # when none is stored or the user gives a new one
$W key                                     # dev card: the key from dev/push.env (or $W key <file>)
printf '%s\n' '<password>' | $W pass        # otherwise: once per session, on stdin (WSL /tmp only)
$W run 'uptime; findmnt -no SOURCE /'      # read-only command; prints [mixer: root@<address>]
$W get <remote file> build/device-logs/<name>   # copy to the PC (git-ignored)
$W forget                                  # at the end of the session (--all: the address too)
```

- Start with `show`. **Address**: stored in WSL `~/.config/dlz-mixer-ssh/host` (outside the
  repo, kept across sessions, never in notes or memory). None stored, a connection that fails, or a
  different mixer or network: ask the user for the address (IP, or the network name such as
  `mackie-dlz-creator-xs.local`) and store it with `host`. Say which address is used when it was
  stored in an earlier session. User `root`.
- **Key first**: a dev card trusts the key `dev/push.sh` uses (`SSH_KEY` in `dev/push.env`, a
  private key without a passphrase). `key` copies it into the session's private folder (mode 600;
  WSL's ssh refuses a key on a Windows drive) and logs in with only that key, before any password.
  A dev card freshly installed from an installer image has no key (only `build-sd.sh` cards get one)
  and new host keys: a refused key there is that, not a broken card. Ask the user to run
  `bash dev/cardkey.sh` in Git Bash (it asks for the card's SSH password itself, so the password
  stays out of the conversation), then `forget` and `key` again.
  In a worktree (no `dev/push.env`) give the path: `$W key '~/.ssh/<file>'` (`~` = the Windows user
  folder) or `C:/...`. No key file, a key with a passphrase (`key` refuses it; the dev card's own key
  is made without one, `docs/DEVELOPMENT.md` "Dev card"), or a mixer that does not take it: ask for
  the password.
- **Password**: only from the user, in this conversation, for this session; never write it into
  the repo, notes, memory or any command line. It goes to `pass` on stdin, through the shell's own
  `printf` (a builtin, so it is on no command line in WSL: not `wsl`'s, not `ssh`'s, not
  `dlz-ssh.sh`'s); `pass` refuses an argument and stores
  it in a private `mktemp -d` folder (mode 700) that `forget` removes. When the user uses a test
  password, remind them to change it and turn SSH keep-on off before the mixer leaves home.
- SSH must be on (Settings, Modded, Support, Remote Login (SSH)). Connection refused or timeout: ask the user, do not
  scan the network.
- Host keys go to the same private folder: each install makes a new card with new keys, so a changed key
  after a reinstall is expected (`forget` clears it). A changed key *without* a reinstall: stop and
  tell the user.

## Read-only: allowed without asking

Reading files and state, small outputs:

- files: `cat`, `head`, `tail`, `less`-free reads, `ls`, `stat`, `find -xdev` (bounded with
  `-maxdepth`), `grep`, `wc`, `md5sum`/`sha256sum` of small files, `file`
- system: `uptime`, `uname -a`, `cat /etc/os-release`, `free -m`, `df -h`, `ps`, `top -bn1`,
  `vmstat 1 <n>` (n <= 30), `cat /proc/...`, `cat /sys/...`, `dmesg`, `lsblk`, `findmnt`,
  `blkid -p`, `ip addr`, `ip route`, `ss -ltnp`, `lsusb`; swap: `cat /proc/swaps` (`swapon` is refused: without
  `--show` it switches swap on)
- systemd: `systemctl status|show|is-active|is-enabled|list-units|list-unit-files|cat`,
  `journalctl` (with `-b`, `-u`, `-n`, `--no-pager`; never `--vacuum/--rotate/--flush`),
  `systemd-analyze`, `systemd-analyze blame|critical-chain`
- copying a file **to the PC** with `get` (reads on the mixer; small files, logs)

The wrapper only lets reads through, as an allowlist (`READ_CMDS` and `seg_ok` in the script): every
command between `;`, `|`, `&&`, `||` must be a reading program by its bare name (or from `/bin`,
`/sbin`, `/usr/bin`, `/usr/sbin`). Some are only allowed with reading arguments: `systemctl` and
`systemd-analyze` with the verbs above and options as `--name=value` (`--property=ActiveState`,
`--lines=5`, not `-p X`/`-n 5`), `ip` with `show`/`list`/`get`, `find` without
`-exec`/`-delete`/`-fprint*`, `dmesg` without clearing, `top -b`, `sed -n 'N,Mp'` only, `awk`
without `system`/`getline`/`|`/program files/a `>` after `print`, `mount` without arguments,
`blkid`/`sort`/`uniq`/`date`/`hostname`/`ss`/`journalctl` without their writing options; these
checked programs take no unquoted `*` `?` `[` (quote the pattern). Refused outright: `$(`, backticks,
`( )`, `{ }`, a `$variable` outside single quotes, an unquoted `<` or `>` (except `>` to `/dev/null`
and `2>&1`), a lone `&`. A read stops after 120 s (`DLZ_SSH_TIMEOUT`), so `-f`/`-w` follows end
there; a confirmed write (`DLZ_SSH_WRITE=1`) has no limit, so it is never cut off halfway. `get` takes remote names of `A-Z a-z 0-9 _ . / + ~ -` only, and overwrites the local file
without asking. A refusal is a stop sign, not an obstacle: do not rephrase the
command to get past it. A refused *read* may be a false positive in the wrapper: tell the user and
leave it at that. The list is only widened in a PR of its own (`AGENTS.md`, "The rules themselves"), with
the case added to `test-guard.sh` (offline, never connects; CI runs it) and ALL OK.

## Anything else: strict confirmation

Before any command that changes state on the mixer (writes a file, restarts or stops a unit,
mounts, kills, changes a setting, installs, reboots), **ask first and wait**:

1. show the exact command, what it changes, how to undo it, and why it is needed;
2. continue only on an explicit yes from the user **in the current turn**, for that command only
   (a yes does not carry over to the next command or to a changed command);
3. run it with `DLZ_SSH_WRITE=1` in front of the `run`, nothing else in the same call. From Git
   Bash the variable must be set inside WSL (a Windows-side variable does not cross into `wsl`):
   `MSYS_NO_PATHCONV=1 wsl -d Ubuntu -e env DLZ_SSH_WRITE=1 bash .claude/skills/mixer-ssh/dlz-ssh.sh run '<command>'`
   (the same for `DLZ_SSH_EARLY=1`).

Prefer the project's own paths over live edits: a change to the mod goes through the repo, the
`device-review` skill and the drop-in update (`DLZDATA/dlzmod-update/`), not through SSH.

## Never, not even with confirmation

The project's hard rules (`AGENTS.md`) apply over SSH too; point to them and refuse:

- no write to the eMMC (`mmcblk1` on a card boot: user area, boot0/boot1, RPMB, ext_csd), no
  remount of it read-write, no `mmc` tool; the eMMC is read-only by design (`dlzmod-emmc-ro`)
- nothing that touches the GD32 (firmware, `/root/.gd32-loaded-*` markers, openocd, `flash-gd32`),
  `gwprog`/`flash-fpga`, or `/root/.dlzlite`. One exception, "The #257 FPGA reload" below
- no Mackie updater (`upgradedaemon`, `upgraderun`, `.upd` files)
- no load tests (big `dd`/copies, `fio`, stress): the mixer has ~120 MB free RAM, a GB copy over
  SSH once hung its screen. Measure in the PC rehearsal or from logs instead
- no secrets in output or notes: password hashes, SSH keys, Wi-Fi credentials, the `lock` value
  (state presence only)

## The #257 FPGA reload

Approved by the maintainer as a test at a silent start (#257: outputs silent, meters moving, the
USB tone back) on the maintainer's own dev card only (on any other mixer: no, ask the maintainer), as a
confirmed write like any other, exactly this command:

```bash
systemctl stop dspserver faderlink && systemctl restart flash-fpga && systemctl start faderlink dspserver
```

`&&`: a failed stop must not load the FPGA under a running dspserver. First, read-only, in one login:

- `systemctl show flash-gd32 --property=ActiveState` is `active`: `flash-fpga` `Requires` it, so a
  restart would start it if it were not; this way the GD32 stays untouched. Not active: do not run it.
- `ls -a /root` shows no `.no-fpga-reflash`: with it, `flash-fpga.sh` skips the load once (and
  deletes it), so the test would load nothing and be read as "the reload did not help".

`flash-fpga` also runs `dlzmod-cardcheck` first; if that refuses, the restart fails and faderlink and
dspserver stay down (no audio) until a reboot: then say so and offer the reboot. After the command,
check `systemctl is-active flash-fpga faderlink dspserver` and the `flash-fpga` journal ("Flashing
Completed"). Never `gwprog` by hand, never another bitstream, never outside a silent start on the dev
card. It re-enumerates USB to the PC (dspserver's PI14, #88).

## Where things are (card boot)

- The card is `mmcblk0` (p1 the system, p2 `DLZDATA`), the eMMC `mmcblk1`; check with `lsblk -o
  NAME,LABEL,SIZE,RO,MOUNTPOINT` before relying on it
- DLZDATA's mount point: find it (`findmnt -rno TARGET -S LABEL=DLZDATA` or `lsblk`); Mackie's
  server mounts it. Logs in its `dlzmod-logs/`: `install-N-<version>.txt` (the installer, highest N =
  newest), boot logs from `dlzmod-bootlog` (copied ~2.5 min into a start that finished, by server.js;
  each start that got that far holds a `report of this start` block from `dlzmod-bootreport`; the
  current one is in `/run/dlzmod-bootlog/` before the copy), update results; the backup in `dlzmod-backup/`
- Fetched logs go to `build/device-logs/` (git-ignored, private), e.g. `install4.txt`
- Mod units: `dlzmod-*` (bootlog, bootreport, cardcheck, emmc-ro, grow-data, netlog, update), Mackie's `evolve-node`
  (server.js/app), `dspserver`, `faderlink`, `flash-fpga`

## Known normal readings (do not chase these)

Check `notes/system.md` before calling a reading odd; the ones that come up every time:

- **Load average ~25 is normal**, not load [device, `notes/system.md`]: core 3 is
  dspserver's (`isolcpus=3`, busy 99 % by design, `nproc` = 3) and dozens of audio threads wake
  together ~590/s, so the load sample keeps catching them runnable. Real load: per-core
  `/proc/stat` over a few seconds (cores 0-2 measured ~8 % busy each)
- the eMMC (`mmcblk1`, its boot0/boot1) shows `RO 1`: the mod's read-only lock (`dlzmod-emmc-ro`)
- `Goodix-TS 1-0014: I2C communication failure: -6` at boot: the DTB also declares the touch chip at
  0x14, where nothing answers; the real one at 0x5d binds and touch works
- `/var/log/syslog` of 100+ MB with NUL bytes in it: many boots in one file, and a switch-off while
  it was being written; read it with `grep -a` and line ranges, never whole
- installer files on DLZDATA dated 1 Jan 1980: FAT's earliest date (the installer sets no clock);
  for other odd dates check the mixer's own clock (`date`) before reading anything into them

## Afterwards

Write what was learned into the notes with **[device]**, without a date (`AGENTS.md`: keep the notes
current), never the password. At the end of the session: `forget`, and remind the user about the
test password and SSH keep-on.

// DLZ Creator Modded additions to Mackie's /srv/server.js, appended by install/patch.py.
// Functions are declarations: they are hoisted, so the patched Mackie code can call them before this
// part of the script has run. The top-level var/const/let (constants, the mod's own state) are for the
// mod's own functions only: a const or let is not usable before its line has run, so a patch in
// patch.py must not use one (tests/hooks.js checks).

// This part: recording and sample names.
// Stock takes the first REC_NNNN in `ls -r` order plus one and falls back to REC_0001 on any shell
// error, without checking that the name is free; it also throws after REC_9999. Here the number is
// above every REC_<n> entry in the recordings folders of all inserted media (SD and USB: two media on
// one mixer never share a number; files and multitrack folders, any case: FAT is case-insensitive).
// The number alone repeats once a folder is emptied or on another mixer, so an animal keeps names
// apart (REC_0003_otter), optionally with the date and time after it (DLZMOD_recStamp). The REC_NNNN
// prefix stays first so stock firmware still counts these files.

// the animals left in this round (DLZMOD_recAnimal); a new round when empty
var DLZMOD_recAnimalQueue = null;

// entries: names in the folder the recording goes to; others: names in the recordings folders of
// the other media (only their numbers count); suffix: the animal ("" for none).
function DLZMOD_pickRecName(entries, suffix, others = []) {
  return DLZMOD_pickNumbered("REC", entries, suffix, others);
}

// <kind>_<n> above every <kind>_<n> in entries and others, any case; kind: REC or RS
function DLZMOD_pickNumbered(kind, entries, suffix, others = []) {
  const lower = kind.toLowerCase() + "_";
  const re = new RegExp("^" + lower + "(\\d{4,})", "i");
  let highest = 0;
  for (const name of entries.concat(others)) {
    const m = re.exec(name);
    if (m) highest = Math.max(highest, Number(m[1]));
  }
  let n = highest + 1;
  // n is above every number in the folder, so this only guards against odd names; no name in the
  // folder starts with the new <kind>_<n>, so the full name (any suffix) is free too
  const taken = (num) => {
    const prefix = lower + String(num).padStart(4, "0");
    return entries.some((e) => e.toLowerCase().startsWith(prefix));
  };
  while (taken(n)) n++;
  const base = kind + "_" + String(n).padStart(4, "0");
  return suffix ? base + "_" + suffix : base;
}

// The base name for a sample the sample recorder keeps (RS_0003), in its folder dir (Recorded_Samples
// on the recording medium; SAMPLE_REC made it and records the take there). Stock takes the first
// RS_NNNN in `ls -r` order plus one, RS_0001 on any error, so a new sample could replace an older one.
// null when the folder cannot be read: then the take is not stored. A pad refers to its sample by
// path and the name is not shown, so no animal
async function DLZMOD_sampleName(dir) {
  const fs = require("fs");
  let entries;
  try {
    entries = await fs.promises.readdir(dir);
  } catch (e) {
    console.error("dlzmod: cannot read " + dir + ", sample not stored:", e.message);
    return null;
  }
  const name = DLZMOD_pickNumbered("RS", entries, "");
  console.log("dlzmod: sample to " + dir + name);
  return name;
}

// Short, friendly animals, lower case a-z only (FAT-safe, no look-alike or awkward words)
function DLZMOD_animals() {
  return ("aardvark alpaca ant antelope badger beaver bee beetle bison bobcat buffalo butterfly camel " +
    "canary caribou cat cheetah chipmunk cicada cobra condor cougar cow coyote crab crane cricket crow " +
    "deer dingo dolphin donkey dove duck eagle elk emu falcon ferret finch firefly flamingo fox frog " +
    "gazelle gecko gerbil gibbon giraffe gnu goat goose gopher gorilla grouse gull hamster hare hawk " +
    "hedgehog heron hippo horse hyena ibex ibis iguana impala jackal jaguar jay kestrel kiwi koala kudu " +
    "ladybug lark lemming lemur leopard lion lizard llama lobster lynx macaw magpie mallard manatee " +
    "marmot meerkat mink mole mongoose moose moth narwhal newt ocelot octopus okapi orca oriole osprey " +
    "ostrich otter owl panda panther parrot pelican penguin pheasant pigeon platypus pony puffin puma " +
    "quail rabbit raccoon raven reindeer robin salmon sardine seahorse seal shark sheep shrimp skylark " +
    "sloth snail sparrow squid starling stork swallow swan tapir tiger toucan trout tuna turtle viper " +
    "vulture walrus wallaby warthog weasel whale wolf wombat woodpecker wren yak zebra").split(" ");
}

// The next animal: a shuffled round of the whole list, no repeat until it is used up (takes in one
// session always differ); a new round after a restart. rnd(n) gives 0..n-1 (crypto by default).
function DLZMOD_recAnimal(rnd) {
  const crypto = require("crypto");
  if (!DLZMOD_recAnimalQueue || !DLZMOD_recAnimalQueue.length) {
    const r = rnd || crypto.randomInt;
    const a = DLZMOD_animals();
    for (let i = a.length - 1; i > 0; i--) {
      const j = r(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    DLZMOD_recAnimalQueue = a;
  }
  return DLZMOD_recAnimalQueue.pop();
}

// The date and time the recording starts in the mixer's zone ("2026-10-11_1430"), when the owner
// turned it on (dlzmod.recDate, the Recording / Routing page) and the clock is right this start
// (internet, by hand or a paired device's time: DLZMOD_clockSource); "" otherwise: the time saved at
// the last power-off can be days behind, and a wrong date in a name misleads more than none.
// chronyc gets 1 s, then the recording starts without it. opts: on, run, now and the zone's paths
// (tests)
async function DLZMOD_recStamp(opts = {}) {
  try {
    const get = globalThis.getDataKey;
    const on = opts.on !== undefined ? opts.on : typeof get === "function" && get("dlzmod.recDate");
    if (!on) return "";
    let timer;
    const how = await Promise.race([
      DLZMOD_clockSource(opts.run || DLZMOD_run),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(""), 1000);
      }),
    ]);
    clearTimeout(timer);
    if (!["internet", "hand", "device"].includes(how)) return "";
    const l = DLZMOD_tzLocal(DLZMOD_tzCurrent(DLZMOD_tzPaths(opts)), (opts.now || Date.now)());
    if (!l) return "";
    const two = (v) => String(v).padStart(2, "0");
    return l.y + "-" + two(l.mo) + "-" + two(l.d) + "_" + two(l.h) + two(l.mi);
  } catch (e) {
    console.error("dlzmod: recording date:", e.message);
    return "";
  }
}

// Returns the base name (no extension) for a new recording in dir, or null when the folder cannot
// be read: then no recording starts, instead of guessing a name that may overwrite a file. others:
// the recordings folders on all media (server.js's "-" for an empty slot and dir itself are
// skipped); one that cannot be read (no medium, no folder yet) only adds no numbers. opts: for
// DLZMOD_recStamp.
async function DLZMOD_recName(dir, others = [], opts = {}) {
  const fs = require("fs");
  const path = require("path");
  const stamp = await DLZMOD_recStamp(opts);
  let entries;
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    entries = await fs.promises.readdir(dir);
  } catch (e) {
    console.error("dlzmod: cannot read " + dir + ", recording not started:", e.message);
    return null;
  }
  let more = [];
  for (const o of others) {
    if (o === dir || !path.isAbsolute(o)) continue;
    // a hung medium (a stick pulled while mounted) must not hold the recording back: 2 s at most
    let timer;
    try {
      more = more.concat(await Promise.race([
        fs.promises.readdir(o),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve([]), 2000);
        }),
      ]));
    } catch (e) {
      // a folder that cannot be read (no medium, no folder yet) only adds no numbers
    }
    clearTimeout(timer);
  }
  const animal = DLZMOD_recAnimal();
  const name = DLZMOD_pickRecName(entries, stamp ? animal + "_" + stamp : animal, more);
  console.log("dlzmod: recording to " + dir + "/" + name);
  return name;
}


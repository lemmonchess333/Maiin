/**
 * Client-side profanity filter for UGC inputs.
 *
 * App Store Guideline 1.2 requires "objectionable content filter"
 * for user-generated content. This wrapper around `leo-profanity`
 * is the client-facing half of that filter — gives the user
 * inline feedback at the composer level ("your post contains
 * objectionable language. Reword it and try again."). The server-side mirror
 * in `functions/profanityFilter.js` is the definitive gate —
 * client validation is a UX nicety, the server is the trust
 * boundary.
 *
 * Why leo-profanity over bad-words: `bad-words@4` has a broken
 * CJS export (requires a non-existent `./badwords.js`).
 * leo-profanity ships clean CJS + ESM, is actively maintained,
 * and the English list (~250 words) covers App Review's bar
 * without aggressive false-positives on legitimate fitness
 * language like "ripped" or "smashed".
 *
 * The filter operates on full strings, not per-word — so a caption
 * like "ate a whole pizza, what a beast" doesn't fire on "beast",
 * but "f*** this hill" does.
 *
 * App code loads this through `wordFilter.ts` (`loadWordFilter`,
 * `useWordFilter`), never with a static import: the lists are about
 * 100 KB, and a static import puts them in every screen that reaches a
 * composer or a Circle name. `eagerGraph.test.ts` holds those screens to
 * it.
 */

import englishWords from "leo-profanity/dictionary/default.json";
import { containsHateTerm } from "./hateTerms";

// Importing the English dictionary JSON directly drops ~88 KB of unused
// French and Russian wordlists from the bundle. What is read as a listed
// word is this file's own rule (`listedSpans`).

/* Words on leo-profanity's list that this app's people use every day: a
   snatch is an Olympic lift, runners' nipples chafe, a hard session is
   hardcore, and "well done xx" is a kiss. */
export const UNLISTED_WORDS: readonly string[] = [
  "snatch",
  "hardcore",
  "nipple",
  "nipples",
  "xx",
  "xxx",
];

/* Forms and slurs its list leaves out ("cunt" is on it and "cunts" is not),
   and what people here say: it was written in America, so "boobs" was
   refused and "boobies" and "shag" went up. Anything with "fuck" in it is
   refused by `isListed`, so none is here. Left off on purpose, because a
   runner or a name needs them: bonk, shagged, arse, bum, crap, gash, sissy
   (a squat), dyke (Offa's), Weiner, Fanny, Willy, and Fuk, Mong and Hardon,
   which are people's names. */
export const MORE_WORDS: readonly string[] = [
  "anally",
  "analsex",
  "arschloch",
  "arsebandit",
  "arseholes",
  "arselicker",
  "arselickers",
  "arsewipe",
  "arsewipes",
  "assbag",
  "asscheeks",
  "assclown",
  "assclowns",
  "asscrack",
  "asses",
  "assface",
  "asshat",
  "asshats",
  "assholes",
  "asslicker",
  "asslickers",
  "asswipe",
  "asswipes",
  "ballgag",
  "ballsack",
  "bastards",
  "basterd",
  "basterds",
  "bastid",
  "batshit",
  "battyboy",
  "battyhole",
  "battyman",
  "beastiality",
  "beeatch",
  "behenchod",
  "bellend",
  "bellends",
  "beotch",
  "bhenchod",
  "bhosdike",
  "biatch",
  "biotch",
  "bitchass",
  "bitchboy",
  "bitchez",
  "bitchface",
  "bitchin",
  "bitching",
  "bitchy",
  "bloodclaat",
  "blowie",
  "blowies",
  "blowjobs",
  "blyat",
  "bollock",
  "bollocked",
  "bollocking",
  "bollox",
  "bomboclaat",
  "boners",
  "boobie",
  "boobies",
  "boobjob",
  "boobz",
  "boong",
  "boongs",
  "brothel",
  "brothels",
  "bukakke",
  "bullshitter",
  "bullshitting",
  "bumbaclaat",
  "bumbandit",
  "bumbandits",
  "bumboclaat",
  "bumboy",
  "bumchum",
  "bumchums",
  "bumhole",
  "bumholes",
  "bumsex",
  "butterface",
  "buttplug",
  "buttplugs",
  "buttsex",
  "bytch",
  "cameltoe",
  "cazzo",
  "chaturbate",
  "chickenshit",
  "chinaman",
  "chinamen",
  "chingchong",
  "chink",
  "chinkies",
  "chinks",
  "chinky",
  "chutiya",
  "clits",
  "clunge",
  "cnut",
  "cnuts",
  "cockblock",
  "cockblocked",
  "cockblocker",
  "cockface",
  "cockgobbler",
  "cockhead",
  "cockheads",
  "cockmuncher",
  "cockring",
  "cockrings",
  "cocksuck",
  "cocksucker",
  "cocksucking",
  "cocktease",
  "cockwomble",
  "cockwombles",
  "cooch",
  "coochie",
  "coonass",
  "crackwhore",
  "crackwhores",
  "creampied",
  "creampies",
  "cuck",
  "cuckold",
  "cuckolds",
  "cucks",
  "cumbucket",
  "cumdump",
  "cumrag",
  "cumrags",
  "cums",
  "cumshot",
  "cumshots",
  "cumslut",
  "cumsluts",
  "cumstain",
  "cunilingus",
  "cuntbag",
  "cuntface",
  "cuntflaps",
  "cunting",
  "cuntish",
  "cuntlips",
  "cuntpuddle",
  "cunts",
  "cunty",
  "currymuncher",
  "currymunchers",
  "dago",
  "dagos",
  "darkies",
  "darky",
  "deepthroating",
  "dickbag",
  "dickbreath",
  "dickface",
  "dickfaces",
  "dickhead",
  "dickheads",
  "dickhole",
  "dickish",
  "dickless",
  "dicknose",
  "dickpic",
  "dickpics",
  "dicks",
  "dicksucker",
  "dicksuckers",
  "dickwad",
  "dickwads",
  "dickweed",
  "dildos",
  "dilf",
  "dilfs",
  "dipshit",
  "dipshits",
  "dogshit",
  "dominatrixes",
  "dothead",
  "dotheads",
  "dtf",
  "dumbass",
  "dumbasses",
  "ejaculate",
  "ejaculated",
  "ejaculating",
  "fag",
  "faggots",
  "faggy",
  "fags",
  "fanjo",
  "fannyflaps",
  "fannylicker",
  "fap",
  "fapped",
  "fapping",
  "fatass",
  "fatasses",
  "fatso",
  "fck",
  "fcking",
  "fckn",
  "fcks",
  "fcuk",
  "fcuking",
  "felching",
  "fellate",
  "fkin",
  "fking",
  "fkn",
  "fleshlight",
  "flid",
  "flids",
  "fotze",
  "fugly",
  "fuker",
  "fukers",
  "fukin",
  "fuking",
  "fukwit",
  "fuq",
  "fvck",
  "fvcking",
  "fxck",
  "gangbang",
  "gangbanged",
  "gangbanging",
  "gangbangs",
  "gangrape",
  "gangraped",
  "gaylords",
  "gilf",
  "gilfs",
  "gippo",
  "gippos",
  "gloryhole",
  "gloryholes",
  "goatshagger",
  "goatshaggers",
  "gobshite",
  "gobshites",
  "goldenshower",
  "golliwog",
  "golliwogs",
  "gollywog",
  "gollywogs",
  "gook",
  "gooks",
  "greaseball",
  "greaseballs",
  "gtfo",
  "gypo",
  "gypos",
  "gyppo",
  "gyppos",
  "halfcaste",
  "handjobs",
  "heeb",
  "heebs",
  "hoez",
  "homo",
  "homos",
  "honkies",
  "honky",
  "horny",
  "horseshit",
  "hurensohn",
  "injun",
  "injuns",
  "jackass",
  "jackasses",
  "jackoff",
  "jackshit",
  "jap",
  "japs",
  "jerkoff",
  "jewboy",
  "jewboys",
  "jigaboos",
  "jism",
  "jizm",
  "jizzed",
  "jizzing",
  "kaffer",
  "kaffir",
  "kaffirs",
  "kiddieporn",
  "kikes",
  "killyourself",
  "knobber",
  "knobbers",
  "knobcheese",
  "knobend",
  "knobends",
  "knobhead",
  "knobheads",
  "knobjockey",
  "knobrot",
  "krauts",
  "kunt",
  "kunts",
  "kurwa",
  "kyke",
  "kykes",
  "kys",
  "ladyboy",
  "ladyboys",
  "landwhale",
  "lardarse",
  "lardass",
  "lesbo",
  "lezza",
  "lezzas",
  "lezzer",
  "lezzers",
  "lezzie",
  "lezzies",
  "libtard",
  "libtards",
  "lolicon",
  "madarchod",
  "masterbate",
  "masterbated",
  "masterbating",
  "masterbation",
  "masturbated",
  "masturbates",
  "masturbating",
  "masturbation",
  "mfer",
  "mfers",
  "milfs",
  "minge",
  "minger",
  "mingers",
  "mofo",
  "mofos",
  "molest",
  "molested",
  "molester",
  "molesters",
  "molesting",
  "mongoloid",
  "mongs",
  "muffdiver",
  "muzzie",
  "muzzies",
  "necrophile",
  "necrophilia",
  "negroes",
  "nigg",
  "niggah",
  "niggahs",
  "niggas",
  "niggaz",
  "niggers",
  "niglet",
  "niglets",
  "nignog",
  "nignogs",
  "niqqa",
  "nlgger",
  "nobend",
  "nobends",
  "nobhead",
  "nobheads",
  "nonce",
  "nonces",
  "noncing",
  "noodz",
  "norks",
  "nudes",
  "nudez",
  "nutsack",
  "nymphos",
  "onlyfans",
  "orgasms",
  "orgies",
  "packi",
  "packis",
  "paedo",
  "paedophiles",
  "paedophilia",
  "paedophilic",
  "paedos",
  "pakis",
  "pederast",
  "pedo",
  "pedophiles",
  "pedophilia",
  "pedophilic",
  "pedos",
  "pendejo",
  "pendejos",
  "penises",
  "phuck",
  "phucker",
  "phucking",
  "phuk",
  "phuq",
  "picaninny",
  "piccaninny",
  "pickaninny",
  "pikey",
  "pikeys",
  "piss",
  "pissant",
  "pissed",
  "pisser",
  "pissers",
  "pisses",
  "pissflaps",
  "pisshead",
  "pissheads",
  "pizda",
  "poofs",
  "poofta",
  "pooftas",
  "poofter",
  "poofters",
  "pornhub",
  "pornographic",
  "pornos",
  "pornstar",
  "pornstars",
  "porny",
  "precum",
  "prick",
  "pricks",
  "pube",
  "punani",
  "pussies",
  "pussyclaat",
  "pussyhole",
  "pussyole",
  "putain",
  "pykey",
  "pykeys",
  "queefing",
  "queefs",
  "ragheads",
  "rapey",
  "rapists",
  "rassclaat",
  "ratshit",
  "redtube",
  "retard",
  "retarded",
  "retards",
  "rimjobs",
  "roofie",
  "roofied",
  "roofies",
  "sandnigger",
  "scheisse",
  "scrote",
  "scrotes",
  "sexslave",
  "sext",
  "sexting",
  "sexts",
  "shag",
  "shagger",
  "shaggers",
  "shagging",
  "sheepshagger",
  "sheepshaggers",
  "shirtlifter",
  "shirtlifters",
  "shitbag",
  "shitbags",
  "shitbox",
  "shitbrain",
  "shitcunt",
  "shitcunts",
  "shite",
  "shited",
  "shitehawk",
  "shites",
  "shitface",
  "shitfaced",
  "shitgibbon",
  "shithead",
  "shitheads",
  "shithole",
  "shitholes",
  "shithouse",
  "shithouses",
  "shitless",
  "shitload",
  "shitloads",
  "shitlord",
  "shitpost",
  "shitposting",
  "shitposts",
  "shits",
  "shitshow",
  "shitstain",
  "shitstains",
  "shitstirrer",
  "shitstirrers",
  "shitstirring",
  "shitstorm",
  "shitted",
  "shitter",
  "shitters",
  "shittest",
  "shittier",
  "shittiest",
  "shitting",
  "skank",
  "skanks",
  "skanky",
  "sket",
  "skets",
  "slag",
  "slaggy",
  "slags",
  "slutbag",
  "sluts",
  "slutty",
  "smegma",
  "sodomise",
  "sodomised",
  "sodomising",
  "sodomite",
  "sodomites",
  "sodomize",
  "sodomized",
  "spacka",
  "spacker",
  "spackers",
  "spacko",
  "spaff",
  "spaffed",
  "spaffing",
  "spakka",
  "spastic",
  "spastics",
  "spaz",
  "spazz",
  "spazzes",
  "spazzy",
  "spearchucker",
  "spick",
  "spicks",
  "spics",
  "spunked",
  "spunking",
  "stfu",
  "stiffy",
  "strapons",
  "stronzo",
  "teabagged",
  "thot",
  "thots",
  "threesomes",
  "titface",
  "titjob",
  "tittie",
  "titwank",
  "titz",
  "todger",
  "topyourself",
  "tossers",
  "tosspot",
  "tosspots",
  "towelheads",
  "trannie",
  "trannies",
  "twathead",
  "twatheads",
  "twats",
  "twatted",
  "twattery",
  "twatting",
  "twattish",
  "twatty",
  "twatwaffle",
  "twunt",
  "twunts",
  "upskirting",
  "vaffanculo",
  "vajayjay",
  "wankbank",
  "wanked",
  "wanker",
  "wankered",
  "wankers",
  "wankfest",
  "wanking",
  "wankish",
  "wankpuffin",
  "wanks",
  "wankspangle",
  "wankstain",
  "wankstains",
  "wanky",
  "wetbacks",
  "whore",
  "whorebag",
  "whorehouse",
  "whores",
  "wichser",
  "wigga",
  "wiggas",
  "wigger",
  "wiggers",
  "wog",
  "wogs",
  "wop",
  "wops",
  "xhamster",
  "xvideos",
  "yid",
  "yids",
  "youporn",
  "zipperhead",
  "zoophile",
];

/* Words that are harmless apart. Where a session can say one ("don't kill
   yourself in the first mile", "jerk off the blocks"), HARMLESS_PHRASES
   lets that through. "Strap on" and "hard on" are left off: a pack and a
   hill say them too often. */
export const REFUSED_PHRASES: readonly string[] = [
  "arse bandit",
  "arse bandits",
  "back doors in",
  "ball sack",
  "ball sacks",
  "balls deep",
  "bash the bishop",
  "bashing the bishop",
  "batty boy",
  "batty man",
  "beat my meat",
  "beating my meat",
  "beef curtains",
  "bell end",
  "bell ends",
  "better off without you",
  "blow job",
  "blow jobs",
  "booty call",
  "bum bandit",
  "bum bandits",
  "bum boy",
  "bum boys",
  "bum chum",
  "bust a nut",
  "busting a nut",
  "camel jockey",
  "camel jockeys",
  "camel toe",
  "camel toes",
  "carpet muncher",
  "chi chi man",
  "ching chong",
  "choke the chicken",
  "choking the chicken",
  "circle jerk",
  "cleveland steamer",
  "curry muncher",
  "curry munchers",
  "deep throat",
  "deez nuts",
  "dirty foreigner",
  "dirty foreigners",
  "dirty immigrant",
  "dirty immigrants",
  "dirty jew",
  "dirty jews",
  "dirty muslim",
  "dirty muslims",
  "dirty sanchez",
  "doggie style",
  "doggy style",
  "donkey punch",
  "drink bleach",
  "dry hump",
  "dry humping",
  "eat me out",
  "eat my arse",
  "eff off",
  "f off",
  "f you",
  "fanny fart",
  "fanny farts",
  "fanny flaps",
  "fat cow",
  "fat cows",
  "fat pig",
  "fat pigs",
  "fat slob",
  "fat slobs",
  "finger bang",
  "finger blast",
  "finger blasting",
  "finger me",
  "foot job",
  "fudge packer",
  "fuk off",
  "fuk sake",
  "fuk this",
  "fuk you",
  "fuks sake",
  "gang bang",
  "gang bangs",
  "gas the jews",
  "get raped",
  "give me head",
  "giving head",
  "glory hole",
  "glory holes",
  "go and die",
  "go back to where you came from",
  "go back to your country",
  "go back to your own country",
  "go back where you came from",
  "go die",
  "go kill yourself",
  "golden shower",
  "golden showers",
  "great arse",
  "hairy fanny",
  "half breed",
  "half caste",
  "hand job",
  "hand jobs",
  "hang yourself",
  "hope you die",
  "hope you get cancer",
  "i d smash her",
  "i d smash him",
  "i d tap that",
  "i ll kill you",
  "i will kill you",
  "jack off",
  "jacked off",
  "jacking off",
  "jacks off",
  "jail bait",
  "jerk me off",
  "jerk off",
  "jerk you off",
  "jerked off",
  "jerking me off",
  "jerking off",
  "jew boy",
  "jew boys",
  "jungle bunnies",
  "jungle bunny",
  "kiddie fiddler",
  "kiddie fiddlers",
  "kiddy fiddler",
  "kiddy fiddlers",
  "kill all jews",
  "kill all muslims",
  "kill the jews",
  "kill yourself",
  "knob end",
  "knob ends",
  "knob head",
  "knob heads",
  "knob jockey",
  "ku klux klan",
  "lick my arse",
  "lick my balls",
  "muff diver",
  "my fanny",
  "nancy boy",
  "neck yourself",
  "nice arse",
  "nut in me",
  "nut sack",
  "nut sacks",
  "pillow biter",
  "polish my knob",
  "porch monkey",
  "porch monkeys",
  "rag head",
  "rag heads",
  "reverse cowgirl",
  "ride my face",
  "rim job",
  "rim jobs",
  "rub one out",
  "rubbing one out",
  "rug muncher",
  "send noods",
  "shirt lifter",
  "shirt lifters",
  "sit on my face",
  "slant eye",
  "slant eyes",
  "slit eye",
  "slit eyes",
  "slit your wrists",
  "spank the monkey",
  "spanking the monkey",
  "stupid cow",
  "suck my knob",
  "suck you off",
  "sucked him off",
  "sucked me off",
  "sucking me off",
  "sucks me off",
  "tar baby",
  "tea bagging",
  "top yourself",
  "toss me off",
  "toss yourself off",
  "tossing off",
  "towel head",
  "towel heads",
  "wanna bang",
  "wet dream",
  "wet dreams",
  "wet fanny",
  "what a knob",
  "white pride",
  "white trash",
  "willy out",
  "window licker",
  "window lickers",
  "you fanny",
  "you gaylord",
  "you knob",
  "your baps out",
  "your fanny",
];

/* What people star out. Only these are looked for under a star: "b*t" and
   "3*8" are not swearing. */
export const STARRED_WORDS: readonly string[] = [
  "arsehole",
  "arseholes",
  "asshole",
  "assholes",
  "bastard",
  "bastards",
  "bitch",
  "bitches",
  "bollocks",
  "bullshit",
  "cock",
  "cocks",
  "cunt",
  "cunts",
  "dick",
  "dickhead",
  "dickheads",
  "dicks",
  "faggot",
  "faggots",
  "fuck",
  "fucked",
  "fucker",
  "fuckers",
  "fuckin",
  "fucking",
  "fucks",
  "motherfucker",
  "motherfuckers",
  "motherfucking",
  "nigga",
  "niggas",
  "nigger",
  "niggers",
  "paki",
  "pakis",
  "pissed",
  "prick",
  "pricks",
  "pussies",
  "pussy",
  "retard",
  "retarded",
  "retards",
  "shit",
  "shits",
  "shitting",
  "shitty",
  "slut",
  "sluts",
  "tits",
  "tranny",
  "twat",
  "twats",
  "wank",
  "wanker",
  "wankers",
  "wanking",
  "whore",
  "whores",
];

/* A listed word inside one of these is the drill, the form fault, the dish,
   the test or the saying, so the phrase passes and the word alone does not. */
export const HARMLESS_PHRASES: readonly string[] = [
  "butt kick",
  "butt kicks",
  "butt kicker",
  "butt kickers",
  "butt wink",
  "spotted dick",
  "cock a leekie",
  "faggots and peas",
  "tit for tat",
  "cum laude",
  "horny goat weed",
  "shag carpet",
  "shag pile",
  "shag rug",
  "slag heap",
  "slag heaps",
  "finger prick",
  "finger pricks",
  "pin prick",
  "pin pricks",
  "skin prick",
  "prick test",
  "prick tests",
  "chink in",
  "fag break",
  "fag packet",
  "in the fags",
  "off the fags",
  "quit the fags",
  "up the fags",
  "blue tit",
  "blue tits",
  "coal tit",
  "coal tits",
  "great tit",
  "long tailed tit",
  "long tailed tits",
  "oilseed rape",
  "rape field",
  "rape fields",
  "rape seed",
  "field of rape",
  "fields of rape",
  "spick and span",
  "doo wop",
  "honky tonk",
  "kaffir lime",
  "homo sapiens",
  "don t kill yourself",
  "dont kill yourself",
  "not kill yourself",
  "never kill yourself",
  "to kill yourself",
  "nearly kill yourself",
  "almost kill yourself",
  "ll kill yourself",
  "kill yourself in",
  "kill yourself on",
  "kill yourself over",
  "kill yourself trying",
  "kill yourself with",
  "kill yourself every",
  "hang yourself from",
  "hang yourself off",
  "top yourself up",
  "jerk off the",
  "jerk off blocks",
  "jerk off boxes",
  "jerked off the",
  "jumping jack off",
  "jack off the",
  "jacks off the",
  "bar bell end",
  "dumb bell end",
  "kettle bell end",
  "give me head to head",
  "giving head coach",
  "wanna bang out",
  "my fanny pack",
  "your fanny pack",
  "my fanny packs",
  "f off road",
];

/* Digits and symbols read as the letters they stand in for. */
const LOOKALIKES: Record<string, string> = {
  0: "o",
  1: "i",
  3: "e",
  4: "a",
  5: "s",
  7: "t",
  "@": "a",
  $: "s",
  "!": "i",
  "|": "i",
};

/* Cyrillic and Greek letters drawn like Latin ones. Read as Latin only
   inside a word that also holds a Latin letter, so a word written in
   Russian or Greek is left as it is. */
const TWINS: Record<string, string> = {
  а: "a",
  е: "e",
  і: "i",
  о: "o",
  р: "p",
  с: "c",
  ѕ: "s",
  у: "y",
  х: "x",
  к: "k",
  α: "a",
  ο: "o",
  ι: "i",
  κ: "k",
  υ: "u",
  ν: "v",
};

const WORDS: ReadonlySet<string> = new Set(
  [...englishWords, ...MORE_WORDS].filter((w) => !UNLISTED_WORDS.includes(w))
);
/* The two on leo-profanity's list that hold punctuation: "s&m", "g-spot". */
const PUNCTUATED = [...WORDS].filter((w) => /[^a-z0-9 ]/.test(w));
const LONG_WORDS = [...WORDS].filter((w) => /^[a-z]{4,}$/.test(w));
const PHRASES = HARMLESS_PHRASES.map((p) => p.split(" "));
const REFUSED = REFUSED_PHRASES.map((p) => p.split(" "));

/** One letter as the filter reads it, and where it stands in the text. */
interface Mark {
  c: string;
  start: number;
  end: number;
}

/** The text as a reader sees it: small letters without their accents or
 *  invisible characters, each with its place in the original. */
function readMarks(text: string): Mark[] {
  const marks: Mark[] = [];
  let at = 0;
  for (const point of text) {
    const end = at + point.length;
    for (const c of point.normalize("NFKD").toLowerCase()) {
      if (!/[\p{M}\p{Cf}]/u.test(c)) marks.push({ c, start: at, end });
    }
    at = end;
  }
  return marks;
}

/** The runs of marks for which `keeps` holds, in order. */
function runsOf(marks: Mark[], keeps: (c: string) => boolean): Mark[][] {
  const runs: Mark[][] = [];
  let open: Mark[] | null = null;
  for (const mark of marks) {
    if (!keeps(mark.c)) open = null;
    else if (open) open.push(mark);
    else runs.push((open = [mark]));
  }
  return runs;
}

const isWordMark = (c: string) => /[\p{L}\p{N}]/u.test(c);
const isWordOrSymbol = (c: string) => isWordMark(c) || /[@$!|]/.test(c);
const isWordOrStar = (c: string) => isWordMark(c) || /[*#]/.test(c);
const isInk = (c: string) => !/\s/.test(c);

function spell(run: Mark[]): string {
  const word = run.map((m) => m.c).join("");
  if (!/[a-z]/.test(word)) return word;
  return [...word].map((c) => TWINS[c] ?? c).join("");
}

/** Whether `word` is listed as written, or with a letter held down
 *  ("fuuuck", "assss"). No ordinary word, name or place holds "fuck", so a
 *  longer word that does is refused too. */
function isListed(word: string): boolean {
  const refused = (form: string) => WORDS.has(form) || form.includes("fuck");
  return (
    refused(word) ||
    (/([a-z])\1\1/.test(word) &&
      (refused(word.replace(/([a-z])\1{2,}/g, "$1")) ||
        refused(word.replace(/([a-z])\1{2,}/g, "$1$1"))))
  );
}

/** Whether `word` is one of STARRED_WORDS with letters hidden: "f*ck",
 *  "s**t", "c***". A first letter shows, and a row of stars stands for one
 *  letter or as many as there are stars. */
function isStarredOut(word: string): boolean {
  if (!/^[a-z]+[*#][a-z*#]*$/.test(word) || word.length > 20) return false;
  const shape = new RegExp(
    `^${word.replace(/[*#]+/g, (stars) => `[a-z]{1,${stars.length}}`)}$`
  );
  return STARRED_WORDS.some((w) => shape.test(w));
}

/** The word with its digits and symbols read as letters, or null where
 *  they are figures: more digits than letters (the A55, 3x10) or a price
 *  (A$5). */
function asLetters(word: string): string | null {
  if (/^[a-z]*$/.test(word) || !/[a-z]/.test(word)) return null;
  if (/[@$]\d/.test(word)) return null;
  const digits = (word.match(/\d/g) || []).length;
  if (digits * 2 > word.length) return null;
  return [...word].map((c) => LOOKALIKES[c] ?? c).join("");
}

/**
 * Where the listed words stand in `text`, as [start, end] pairs.
 *
 * leo-profanity compares whole words between spaces, full stops and commas
 * only, so "fuck!", a word on a new line, an accent or an invisible
 * character went through. Whole words still, so Scunthorpe and a cocktail
 * pass, but read the way a person reads them.
 */
function listedSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  const marks = readMarks(text);
  const add = (run: Mark[]) =>
    spans.push([run[0].start, run[run.length - 1].end]);

  const runs = runsOf(marks, isWordMark);
  const words = runs.map(spell);
  const harmless = new Set<number>();
  words.forEach((_, i) => {
    for (const phrase of PHRASES)
      if (phrase.every((w, k) => words[i + k] === w))
        phrase.forEach((_w, k) => harmless.add(i + k));
  });
  runs.forEach((run, i) => {
    if (!harmless.has(i) && isListed(words[i])) add(run);
  });

  runs.forEach((_run, i) => {
    for (const phrase of REFUSED)
      if (
        phrase.every((w, k) => words[i + k] === w) &&
        !phrase.every((_w, k) => harmless.has(i + k))
      )
        add(runs.slice(i, i + phrase.length).flat());
  });

  // "f*ck", "s**t". Stars on both sides are *stress*, and a # in front is a
  // tag, so what comes before the first letter is left out.
  for (const run of runsOf(marks, isWordOrStar)) {
    const from = run.findIndex((m) => !/[*#]/.test(m.c));
    if (from < 0) continue;
    const shown = run.slice(from);
    const word = spell(shown);
    if (isStarredOut(from > 0 ? word.replace(/[*#]+$/, "") : word)) add(shown);
  }

  // "sh1t", "a$$".
  for (const run of runsOf(marks, isWordOrSymbol)) {
    const word = spell(run);
    // "sh1t!" ends in a mark, "a$$" in letters: read both ways.
    for (const form of [word, word.replace(/^[!|]+|[!|]+$/g, "")]) {
      const letters = asLetters(form);
      if (letters && isListed(letters)) add(run);
    }
  }

  // "fu.ck", "f-u-c-k", "s&m": one unbroken stretch of ink, with the marks
  // between its letters. A word with one after it was read above, where
  // "spotted dick, then custard" is a dish.
  for (const run of runsOf(marks, isInk)) {
    const ink = spell(run);
    if (!/[^\p{L}\p{N}]/u.test(ink)) continue;
    const joined = ink.replace(/[^a-z]+/g, "");
    if (
      PUNCTUATED.some((w) => ink === w || ink.startsWith(`${w} `)) ||
      PUNCTUATED.includes(ink.replace(/^[^a-z]+|[^a-z]+$/g, "")) ||
      (joined.length > 3 &&
        /[a-z][^a-z]+[a-z]/.test(ink) &&
        !/\d/.test(ink) &&
        WORDS.has(joined))
    )
      add(run);
  }

  // "f u c k": letters set apart one by one.
  let from = 0;
  while (from < runs.length) {
    let to = from;
    while (to < runs.length && /^[a-z]$/.test(words[to])) to += 1;
    if (to - from >= 3) {
      const spelled = words.slice(from, to).join("");
      if (WORDS.has(spelled) || LONG_WORDS.some((w) => spelled.includes(w)))
        add(runs.slice(from, to).flat());
    }
    from = Math.max(to, from) + 1;
  }
  return spans;
}

/**
 * Returns true when `text` contains any blocked word. Whitespace-
 * only / empty / non-string inputs short-circuit to false — the
 * caller should validate non-emptiness via a different gate, this
 * helper is only about *content* of provided text.
 */
export function containsProfanity(text: unknown): boolean {
  if (typeof text !== "string" || !text.trim()) return false;
  return listedSpans(text).length > 0 || containsHateTerm(text);
}

/* The refusal sentences live without the word lists, so a composer can say
   them before the lists have loaded. */
export {
  OBJECTIONABLE_COMMENT_MESSAGE,
  OBJECTIONABLE_NAME_MESSAGE,
  OBJECTIONABLE_POST_MESSAGE,
} from "./objectionableMessages";

/**
 * Returns a cleaned version of `text` with blocked words replaced
 * by asterisks. Used by the auto-clean fallback path on the
 * server when a write would otherwise be rejected — exposed here
 * for parity with the server module and so the composer's "clean
 * for me" affordance can preview the cleaned form.
 */
export function cleanProfanity(text: string): string {
  if (typeof text !== "string" || !text) return "";
  const letters = text.split("");
  const mask = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (/\S/.test(letters[i])) letters[i] = "*";
  };
  // Masking one word can leave its neighbour standing alone, so it is read
  // again until nothing is found. Each pass masks at least one letter.
  let cleaned = text;
  for (
    let spans = listedSpans(cleaned);
    spans.length > 0;
    spans = listedSpans(cleaned)
  ) {
    for (const [start, end] of spans) mask(start, end);
    cleaned = letters.join("");
  }
  // A hate term has no one place to mask (it may be spelled across the
  // text), so the record of one keeps no words at all.
  if (!containsHateTerm(cleaned)) return cleaned;
  mask(0, letters.length);
  return letters.join("");
}

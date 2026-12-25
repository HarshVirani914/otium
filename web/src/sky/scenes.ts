// The picture beside a job: which drawing its place has, and in which colours. A city with a
// drawing gets it; any other place gets a general one, so that no job is shown in a wrong city.
// Owns the drawings, in a 400 by 240 field; showing them is scene.tsx's.

export type Scene = "harbour" | "tower" | "alps" | "spires" | "sea" | "wind" | "hills" | "roofs" | "bridge" | "firs"

export interface Drawing {
  /** What it shows, for those who cannot see it. */
  words: string
  far: string
  near: string
  /** The height of the ground at the left and right edge, where a wide picture goes on. */
  edges: [left: number, right: number]
  /** The disc's middle, and the height at which it is cut. */
  disc: [x: number, y: number, cut: number]
}

export const DRAWINGS: Record<Scene, Drawing> = {
  harbour: {
    words: "Harbour cranes in front of the sun",
    far: "M0 240V214H400V240Z",
    near: "M0 226H400V240H0Z M70 226V130H78V226Z M118 226V130H126V226Z M36 121H196V131H36Z M92 121L104 82H111L122 121Z M66 176H130V183H66Z M240 226V150H247V226Z M282 226V150H289V226Z M212 143H356V151H212Z M259 143L268 110H274L284 143Z M140 226V204H176V226Z M180 226V192H222V226Z M300 226V206H346V226Z",
    edges: [226, 226],
    disc: [262, 120, 156],
  },
  tower: {
    words: "A television tower in front of the sun",
    far: "M0 240V186H46V172H96V194H150V180H250V190H296V170H352V184H400V240Z",
    near: "M0 230H400V240H0Z M195 240L198 114H202L205 240Z M184 102a16 16 0 1 1 32 0a16 16 0 1 1 -32 0Z M198.4 88V26H201.6V88Z M0 240V210H60V200H120V216H172V240Z M228 240V206H290V216H340V202H400V240Z",
    edges: [210, 202],
    disc: [200, 118, 150],
  },
  alps: {
    words: "Twin domed towers in front of the Alps",
    far: "M0 240V196L62 140L104 178L176 108L246 182L306 134L400 206V240Z",
    near: "M152 240V122H182V240Z M150 122a17 21 0 0 1 34 0Z M165.500 104V84h3V104Z M214 240V122H244V240Z M212 122a17 21 0 0 1 34 0Z M227.500 104V84h3V104Z M120 240V190L136 178H260L278 190V240Z",
    edges: [240, 240],
    disc: [306, 92, 112],
  },
  spires: {
    words: "Two cathedral spires in front of the sun",
    far: "M0 240V208H400V240Z",
    near: "M138 226V130L161 34L184 130V226Z M192 226V130L215 34L238 130V226Z M238 226V160H326L342 176V226Z M0 220H400V240H0Z",
    edges: [220, 220],
    disc: [292, 112, 142],
  },
  sea: {
    words: "A sailing boat in front of the sun",
    far: "M0 240V196H400V240Z",
    near: "M236 186V96L292 186Z M229 186V118L196 186Z M190 194H300L284 212H206Z M0 240V222Q50 208 100 222T200 222T300 222T400 222V240Z",
    edges: [222, 222],
    disc: [128, 150, 158],
  },
  wind: {
    words: "Wind turbines on hills",
    far: "M0 240V204Q110 168 220 204T400 190V240Z",
    near: "M98 240L101 110H105L108 240Z M99 108L97 36L107 107Z M104 104L168 144L102 112Z M104 112L40 144L101 104Z M277 240L279 142H282L285 240Z M277 141L276 88L284 141Z M281 138L329 168L280 144Z M282 144L234 168L279 138Z M0 240V228Q120 208 240 228T400 224V240Z",
    edges: [228, 224],
    disc: [208, 120, 152],
  },
  hills: {
    words: "Poplars on hills in front of the sun",
    far: "M0 240V190Q90 130 190 178T400 150V240Z",
    near: "M0 240V214Q120 176 230 210T400 200V240Z M92 200V172H96V200Z M94 92Q114 138 94 184Q74 138 94 92Z M126 200V178H130V200Z M128 112Q145 148 128 186Q111 148 128 112Z M312 208V184H316V208Z M314 108Q333 150 314 192Q295 150 314 108Z",
    edges: [214, 200],
    disc: [220, 116, 146],
  },
  roofs: {
    words: "Rooftops in front of the sun",
    far: "M0 240V188H60V168L86 144L112 168V188H172V174H240V188H288V162L314 138L340 162V184H400V240Z",
    near: "M0 240V208H26L64 166L102 208H122V184H176V208H196L240 154L284 208H304V192H354V208H400V240Z M80 184V156H90V196Z M258 176V146H268V190Z M136 184V170H142V184Z M326 192V176H332V192Z",
    edges: [208, 208],
    disc: [152, 108, 140],
  },
  bridge: {
    words: "A bridge with arches in front of the sun",
    far: "M0 240V176Q70 146 150 170T300 160T400 172V240Z",
    near: "M0 168H400V240H372A52 52 0 0 0 268 240H252A52 52 0 0 0 148 240H132A52 52 0 0 0 28 240H0Z M78 168V126H82V168Z M74 118h12v10h-12Z M198 168V126H202V168Z M194 118h12v10h-12Z M318 168V126H322V168Z M314 118h12v10h-12Z",
    edges: [168, 168],
    disc: [262, 104, 132],
  },
  firs: {
    words: "Fir trees in front of the sun",
    far: "M0 240V184L50 150L96 180L150 142L214 184L270 150L330 182L400 146V240Z",
    near: "M0 218H400V240H0Z M34 222L68 118L102 222Z M96 222L122 148L148 222Z M262 222L292 132L322 222Z M306 222L342 98L378 222Z M196 222L214 170L232 222Z",
    edges: [218, 218],
    disc: [196, 112, 144],
  },
}

/** Cities that have a drawing, by each name a posting may give them, without accents. */
export const CITIES: Record<string, Scene> = {
  hamburg: "harbour",
  berlin: "tower",
  munich: "alps",
  munchen: "alps",
  muenchen: "alps",
  cologne: "spires",
  koln: "spires",
  koeln: "spires",
  kiel: "sea",
  rostock: "sea",
  flensburg: "sea",
}

/** The drawings of no city in particular. */
export const GENERAL: readonly Scene[] = ["wind", "hills", "roofs", "bridge", "firs"]

/** Words that name no place one could draw. */
const NOWHERE = new Set("remote homeoffice home office mobile anywhere worldwide in within from germany deutschland europe europa eu emea bundesweit nationwide".split(" "))

/** What of a posting decides its picture. */
export interface Placed {
  place: string
  workMode: string | null
  company: string
}

const wordsOf = (text: string): string[] => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)

/** A number that is always the same for the same text. */
function numberOf(text: string): number {
  let n = 2166136261
  for (const c of text) n = Math.imul(n ^ (c.codePointAt(0) as number), 16777619)
  // The low bits alone repeat for texts of one length.
  return (n ^ (n >>> 15)) >>> 0
}

/** The drawing of a job's place: its city's, the sea for a remote job, or a general one. */
export function sceneOf({ place, workMode, company }: Placed): Scene {
  const words = wordsOf(place)
  const city = words.find((w) => Object.hasOwn(CITIES, w))
  if (city !== undefined) return CITIES[city] as Scene
  const remote = workMode === "remote" || words.includes("remote")
  if (remote && words.every((w) => NOWHERE.has(w))) return "sea"
  return GENERAL[numberOf(words.length > 0 ? words.join(" ") : company) % GENERAL.length] as Scene
}

export interface Colours {
  sky: string
  disc: string
  far: string
  near: string
}

const COLOURS: readonly Colours[] = [
  { sky: "#ffc83d", disc: "#ff4d1f", far: "#2563eb", near: "#0b1230" },
  { sky: "#ff8fb8", disc: "#ffffff", far: "#c2347a", near: "#3a0f3d" },
  { sky: "#7fe0cf", disc: "#ff4d1f", far: "#148f8a", near: "#06373f" },
  { sky: "#a9d4ff", disc: "#ffc83d", far: "#4b7fe0", near: "#12265e" },
  { sky: "#ff7a4d", disc: "#ffd84d", far: "#c93a1b", near: "#3b0d14" },
  { sky: "#c7e86b", disc: "#ffffff", far: "#5fa83a", near: "#14401f" },
]

/** A job's picture, always the same for the same company and place. */
export function pictureOf(job: Placed): { drawing: Drawing; colours: Colours } {
  return { drawing: DRAWINGS[sceneOf(job)], colours: COLOURS[numberOf(`${job.company}, ${job.place}`) % COLOURS.length] as Colours }
}

const NIGHT = "#04081a"
/** A colour mixed with a share of another, both as #rrggbb. */
const mixed = (a: string, b: string, share: number): string =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - share) + parseInt(b.slice(i, i + 2), 16) * share).toString(16).padStart(2, "0")).join("")}`

/** The colours of a job's picture when it fills the page, with the ink its sky is written on in; in the dark its ground colour is the sky. */
export function viewColoursOf(job: Placed, dark: boolean): Colours & { ink: string } {
  const { colours } = pictureOf(job)
  if (!dark) return { ...colours, ink: colours.near }
  return { sky: colours.near, disc: colours.disc, far: mixed(colours.far, NIGHT, 0.35), near: mixed(colours.near, NIGHT, 0.7), ink: "#ffffff" }
}

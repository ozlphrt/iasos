import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public', 'audio', 'tour');
const MANIFEST_PATH = path.join(ROOT, 'src', 'data', 'historianTourChapters.json');
const TTS_SCRATCH =
  process.env.TTS_TOOLS_DIR ||
  'C:/Users/ozalp/.gemini/antigravity/brain/07dc32b4-04ff-4ab8-bc51-6cf915948087/scratch/tts-tools';
const GAP_SEC = 0.55;

const CHAPTERS = [
  {
    id: 'ch01-mausoleum',
    title: 'Mainland Mausoleum (Balık Pazarı)',
    era: 'Bronze Age – Modern',
    featureIds: ['mausoleum-fish-market', 'aqueduct-north', 'chamber-tombs'],
    waypointStart: 0,
    waypointEnd: 7,
    narrationText:
      'Welcome to Iasos, a maritime city of ancient Caria on the southwestern coast of Türkiye, settled continuously for over four thousand years from Bronze Age Minoan and Mycenaean seafarers through Classical Greece, Imperial Rome, and the Byzantine Middle Ages. We begin inside the second-century Roman Mausoleum, long nicknamed Balik Pazari—the Fish Market. Gliding through its four-sided arcaded courtyard, notice the veined marble paving surrounding a stepped podium, grand eight-step eastern staircase, twin funerary altars, and East-facing Corinthian temple tomb, standing beside the first-century Roman aqueduct and rock-cut chamber tombs of the mainland necropolis. Today, this monumental court preserves sculpted sarcophagi and inscriptions as an open-air museum. Leaving the necropolis behind, we cross the low isthmus toward the monumental entrance of the Roman Agora.',
  },
  {
    id: 'ch02-agora',
    title: 'North Propylon & Roman Agora',
    era: '4th c. BCE – 6th c. CE',
    featureIds: ['agora', 'agora-naiskos', 'tripartite-building'],
    waypointStart: 7,
    waypointEnd: 14,
    narrationText:
      "Passing through the North Propylon, we glide directly inside the Roman Agora—the ceremonial, religious, and commercial heart of ancient Iasos. Built over a fourth-century BCE civic square, this vast sixty-two by eighty-two meter marble plaza was framed on all four sides by shaded double-aisled Corinthian porticoes, dedicated under Emperors Hadrian and Antoninus Pius in the one thirties CE. Look closely across the open court: right at its center rises the Late Hellenistic naiskos shrine, while bronze braziers and marble statues once punctuated the colonnades where merchants traded prized Carian red-veined marble, olive oil, and clay amphorae. Carved across these very stone walls and piers, hundreds of inscribed civic decrees recorded treaties, festivals, athletic honors, and generous benefactors for generations to read. Centuries later, Early Byzantine builders raised a fifth-century Christian basilica directly across the marble paving, and beside the southeast corner rose the brick-vaulted Tripartite Building. As we linger toward the southern stoa, the city's council house comes directly into view.",
  },
  {
    id: 'ch03-bouleuterion',
    title: 'Bouleuterion (Council Hall)',
    era: '4th c. BCE – 1st c. CE',
    featureIds: ['bouleuterion'],
    waypointStart: 14,
    waypointEnd: 21,
    narrationText:
      "Directly behind the southwest portico opens the Bouleuterion—Iasos's open-sky council hall and senate. Founded in the fourth century BCE and remodeled in the first century CE, look inside at its ten stepped semicircular marble seating tiers divided by radial stairways, carved lion's-paw seat ends, the inlaid red-and-white marble orchestra, and the two-storey marble stage and speaker's bema where civic decrees were debated.",
  },
  {
    id: 'ch04-south-agora',
    title: 'South Agora Precinct',
    era: '4th c. BCE – Roman',
    featureIds: ['south-agora'],
    waypointStart: 21,
    waypointEnd: 27,
    narrationText:
      'Immediately south we enter the elongated South Agora sanctuary court, framed by Roman Imperial porticoes around a fourth-century BCE Hecatomnid distyle temple. Traditionally linked to Artemis Astias, its exact civic and sacred identity remains an active debate among historians. Leaving the civic complex behind, we glide east directly over the terraced hillside houses toward the grand Hillside Theatre.',
  },
  {
    id: 'ch05-theatre',
    title: 'The Hillside Theatre',
    era: 'Hellenistic – 1887',
    featureIds: ['theatre'],
    waypointStart: 27,
    waypointEnd: 33,
    narrationText:
      'Gliding in over the terraced houses straight above the monumental Hillside Theatre carved into the eastern slope of the acropolis, we look directly inside its semicircular bowl. First laid out in the Hellenistic era and remodeled under Rome, its stage building features a raised stone pulpitum and three classic doorways opening toward the broad orchestra where choruses, festivals, and civic assemblies gathered. Above rise twenty-five finely dressed Carian limestone seating tiers, split cleanly into six wedges by radial stairways and bisected by a wide paved diazoma walkway overlooking the water below. Though much of its finest marble revetment was stripped in eighteen eighty-seven to construct quays in Istanbul, the surviving stone cavea and retaining walls remain breathtaking. Turning northeast past the stage building, we descend toward the fortified East Gate.',
  },
  {
    id: 'ch06-east-gate',
    title: 'East Gate, Walls & Zeus Precinct',
    era: '4th c. BCE – Byzantine',
    featureIds: ['east-gate', 'walls-peninsula', 'zeus-precinct'],
    waypointStart: 33,
    waypointEnd: 36,
    narrationText:
      'Approaching the fortified East Gate between its twin square towers, we pass the sacred precinct of Zeus Megistos and the fourth-century BCE peninsula curtain walls. Built in fitted ashlar and polygonal courses along the coastal ridges, these defences were repeatedly repaired in Late Antique and Byzantine times before opening directly onto the harbor front.',
  },
  {
    id: 'ch07-east-harbour',
    title: 'Eastern Harbour',
    era: 'Ancient – Medieval Trade',
    featureIds: ['harbour-east'],
    waypointStart: 36,
    waypointEnd: 42,
    narrationText:
      'Beyond the East Gate stretches the Eastern Harbour—a broad natural commercial anchorage where merchant vessels loaded famed Carian red-veined marble, olive oil, and salted fish for voyages across the Roman and Byzantine Mediterranean. Sweeping south across the bay, we climb back inland over the terraced residential slopes toward the fortified acropolis summit.',
  },
  {
    id: 'ch08-acropolis-housing',
    title: 'Acropolis & Residential Terraces',
    era: 'Hellenistic – 13th c. CE',
    featureIds: ['acropolis-ridge', 'housing-se', 'housing-south'],
    waypointStart: 42,
    waypointEnd: 47,
    narrationText:
      'Rising high above the rocky Acropolis summit, we look across medieval Byzantine fortifications—the Kastron—crowned along this commanding ridge to guard both bays and the surrounding gulf. Descending south, olive-clad contours support terraced Hellenistic and Roman courtyard houses stepping gracefully toward the lower hillside villa quarter.',
  },
  {
    id: 'ch09-mosaics-house',
    title: 'House of the Mosaics (Villa I)',
    era: '1st c. BCE – 3rd c. CE',
    featureIds: ['mosaics-house'],
    waypointStart: 47,
    waypointEnd: 50,
    narrationText:
      'Gliding low right over Villa One, known as the House of the Mosaics, we look straight into its open three-sided columned peristyle courtyard and row of northern living rooms. First built in the late first century BCE with rainwater cisterns and tiled roofs, this prosperous townhouse was richly renovated in the late second and third centuries with geometric and figured mosaic floors.',
  },
  {
    id: 'ch10-demeter',
    title: 'Sanctuary of Demeter and Kore',
    era: '4th c. BCE – 3rd c. CE',
    featureIds: ['demeter-kore'],
    waypointStart: 50,
    waypointEnd: 54,
    narrationText:
      'Just south on the windswept tip of the peninsula opens the Sanctuary of Demeter and Kore, dedicated to the harvest goddess and her daughter Persephone. Look inside its stepped limestone temenos enclosure framing the open-front votive shrine and carved altar, where generations dedicated thousands of terracotta figurines and lamps from the Classical era through Imperial Rome. Leaving the headland, we glide west toward the twin harbour moles.',
  },
  {
    id: 'ch11-west-harbour',
    title: 'Western Harbour & Byzantine Tower',
    era: 'Hellenistic – Byzantine',
    featureIds: ['harbour-west', 'phase-late'],
    waypointStart: 54,
    waypointEnd: 60,
    narrationText:
      'Sweeping across the sheltered Western Harbour, we pass the boulder-armoured twin stone breakwaters framing a fifty-four-meter sea entrance, guarded by the formidable buttressed Byzantine tower that once secured the harbour chain. Inside lies a five-hundred-seventy-five-meter calm anchorage lined with stone quays and storage warehouses. Passing north along the quiet bay and across the mainland necropolis hills, our culminating landmark rises ahead on the northern ridge—the monumental Bakdakhin Tomb.',
  },
  {
    id: 'ch12-bakdakhin',
    title: 'Bakdakhin Tomb (Horologhion)',
    era: '2nd–3rd c. CE',
    featureIds: ['baldachin-tomb'],
    waypointStart: 60,
    waypointEnd: 65,
    narrationText:
      'Here on the rocky northern slopes stands our grand finale: the monumental Bakdakhin Tomb, locally nicknamed Saat Kulesi—the Clock Tower—though it never held a clock or bell. Built in the second or third century CE, this nine-meter two-storey Roman funerary monument pairs a vaulted lower burial chamber entered through a framed south doorway with three interior arched niches beneath an open upper pavilion. Look closely at its three tall red-brick-and-stone arches, slender front columns, thin-coursed schist masonry, and raised elliptical sail vault glowing warmly in the late-afternoon light—originally finished with dressed limestone on the south facade and smooth marble-imitating lime plaster across its sides.',
  },
  {
    id: 'ch13-finale',
    title: 'Explore Ancient Iasos',
    era: 'Interactive Free Exploration',
    featureIds: [],
    waypointStart: 65,
    waypointEnd: 71,
    narrationText:
      'As we return smoothly along the northern coast toward Balik Pazari across four millennia of history at Iasos, the peninsula is now yours to explore. Now get into Drone mode, fly over to the monuments and artifacts, walk inside the buildings, and listen to their stories.',
  },
];

function getWavDurationSec(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44) return 0;
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') byteRate = buf.readUInt32LE(offset + 16);
    if (id === 'data') {
      dataSize = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (!byteRate || !dataSize) return 0;
  return Number((dataSize / byteRate).toFixed(2));
}

function getMp3DurationSec(filePath) {
  const buf = fs.readFileSync(filePath);
  // 96 kbps CBR MP3 => 12000 bytes/sec (skip ID3v2 header if present)
  let start = 0;
  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'ID3') {
    const tagSize =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    start = 10 + tagSize;
  }
  const bytes = Math.max(0, buf.length - start);
  return Number((bytes / 12000).toFixed(2));
}

async function generateWithEdgeTts(onlySet = null) {
  const req = createRequire(import.meta.url);
  const pkgPath = path.join(TTS_SCRATCH, 'node_modules', 'msedge-tts');
  const { MsEdgeTTS, OUTPUT_FORMAT } = req(pkgPath);
  const results = [];
  for (const ch of CHAPTERS) {
    const outFile = `${ch.id}.mp3`;
    const outPath = path.join(OUT_DIR, outFile);
    if (onlySet && !onlySet.has(ch.id)) {
      if (!fs.existsSync(outPath)) {
        throw new Error(`--only specified, but existing MP3 is missing: ${outFile}`);
      }
      const stat = fs.statSync(outPath);
      const dur = getMp3DurationSec(outPath);
      console.log(`[reuse]    ${outFile}: ${stat.size} bytes, ${dur}s`);
      results.push({ ...ch, audioFile: outFile, durationSec: dur });
      continue;
    }
    const tts = new MsEdgeTTS();
    await tts.setMetadata(
      'en-US-AvaMultilingualNeural',
      OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3
    );
    const { audioStream } = tts.toStream(ch.narrationText, { rate: '0%' });
    await new Promise((resolve, reject) => {
      const ws = fs.createWriteStream(outPath);
      audioStream.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      audioStream.on('error', reject);
    });
    const stat = fs.statSync(outPath);
    if (stat.size < 100000) {
      throw new Error(`Generated MP3 too small: ${outFile} (${stat.size} bytes)`);
    }
    const dur = getMp3DurationSec(outPath);
    console.log(`[edge-tts] ${outFile}: ${stat.size} bytes, ${dur}s`);
    results.push({ ...ch, audioFile: outFile, durationSec: dur });
    if (typeof tts.close === 'function') tts.close();
  }
  return results;
}

function generateWithWindowsSapi() {
  const results = [];
  for (const ch of CHAPTERS) {
    const outFile = `${ch.id}.wav`;
    const outPath = path.join(OUT_DIR, outFile);
    const escapedText = ch.narrationText.replace(/'/g, "''");
    const escapedOut = outPath.replace(/'/g, "''");
    const ps = `
      Add-Type -AssemblyName System.Speech;
      $s = New-Object System.Speech.Synthesis.SpeechSynthesizer;
      $s.SelectVoice('Microsoft Zira Desktop');
      $s.Rate = -1;
      $s.Volume = 100;
      $s.SetOutputToWaveFile('${escapedOut}');
      $s.Speak('${escapedText}');
      $s.Dispose();
    `;
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      stdio: 'inherit',
    });
    const stat = fs.statSync(outPath);
    if (stat.size < 10000) {
      throw new Error(`Generated WAV too small: ${outFile} (${stat.size} bytes)`);
    }
    const dur = getWavDurationSec(outPath);
    console.log(`[sapi-zira] ${outFile}: ${stat.size} bytes, ${dur}s`);
    results.push({ ...ch, audioFile: outFile, durationSec: dur });
  }
  return results;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg
    ? new Set(
        onlyArg
          .slice('--only='.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    : null;

  if (!onlySet) {
    // Remove stale files from prior full engine runs
    for (const existing of fs.readdirSync(OUT_DIR)) {
      if (existing.endsWith('.mp3') || existing.endsWith('.wav')) {
        fs.unlinkSync(path.join(OUT_DIR, existing));
      }
    }
  }

  let items;
  let engine = 'edge-tts (en-US-AvaMultilingualNeural 96kbps)';
  try {
    items = await generateWithEdgeTts(onlySet);
  } catch (err) {
    if (onlySet) {
      throw new Error(`msedge-tts failed during --only run (${err.message}); aborting to avoid mixing engines.`);
    }
    console.warn(`msedge-tts failed (${err.message}); falling back to Windows SAPI (Microsoft Zira Desktop).`);
    for (const existing of fs.readdirSync(OUT_DIR)) {
      if (existing.endsWith('.mp3') || existing.endsWith('.wav')) {
        fs.unlinkSync(path.join(OUT_DIR, existing));
      }
    }
    engine = 'windows-sapi (Microsoft Zira Desktop)';
    items = generateWithWindowsSapi();
  }

  let cursor = 0;
  const manifest = items.map((item, idx) => {
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + item.durationSec).toFixed(2));
    cursor = endSec + (idx < items.length - 1 ? GAP_SEC : 0);
    return {
      id: item.id,
      index: idx,
      title: item.title,
      era: item.era,
      featureIds: item.featureIds,
      audioFile: item.audioFile,
      durationSec: item.durationSec,
      startSec,
      endSec,
      narrationText: item.narrationText,
      waypointStart: item.waypointStart,
      waypointEnd: item.waypointEnd,
    };
  });

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  console.log(
    `Wrote ${manifest.length} chapters via ${engine}; total duration ${cursor.toFixed(2)}s -> ${MANIFEST_PATH}`
  );
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

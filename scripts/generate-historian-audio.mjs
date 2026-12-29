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
    id: 'ch01-bakdakhin',
    title: 'Bakdakhin Tomb (Horologhion)',
    era: 'Bronze Age – 3rd c. CE',
    featureIds: ['baldachin-tomb'],
    waypointStart: 0,
    waypointEnd: 3.8,
    narrationText:
      'Welcome to Iasos, a maritime city of ancient Caria on the southwestern coast of Türkiye, settled continuously for over four thousand years from Bronze Age Minoan and Mycenaean seafarers through Classical Greece, Imperial Rome, and the Byzantine Middle Ages. We begin on the rocky slopes of the northern mainland necropolis at the monumental Bakdakhin Tomb, locally nicknamed Saat Kulesi—the Clock Tower—though it never held a clock or bell. Dating to the second or third century CE, this nine-meter Roman funerary monument pairs a vaulted lower burial chamber with three arched niches beneath an open upper pavilion framed by three tall brick-and-stone arches and slender front columns. Originally clad in dressed limestone blocks on its south facade and smooth marble-imitating lime plaster across its sides, its raised elliptical sail vault still commands the mainland hills as we sweep southwest along the northern shore.',
  },
  {
    id: 'ch02-mausoleum',
    title: 'Mainland Mausoleum (Balık Pazarı)',
    era: '1st–2nd c. CE – Modern',
    featureIds: ['mausoleum-fish-market', 'aqueduct-north', 'chamber-tombs'],
    waypointStart: 3.8,
    waypointEnd: 7.4,
    narrationText:
      'Gliding southwest along the mainland shore, we arrive at the second-century Roman Mausoleum, long nicknamed Balik Pazari—the Fish Market. Inside its four-sided arcaded courtyard rises a stepped podium and East-facing Corinthian temple tomb, standing beside the first-century Roman aqueduct and rock-cut chamber tombs of the mainland necropolis. Today, this monumental court preserves sculpted sarcophagi and inscriptions from across Iasos as an open-air archaeological museum. Leaving the necropolis behind, we cross the low isthmus that once joined this rocky island to the Carian shore.',
  },
  {
    id: 'ch03-agora',
    title: 'North Propylon & Roman Agora',
    era: '4th c. BCE – 6th c. CE',
    featureIds: ['agora', 'agora-naiskos', 'tripartite-building'],
    waypointStart: 7.4,
    waypointEnd: 10.0,
    narrationText:
      "Entering through the North Propylon, we glide into the Roman Agora—the ceremonial and commercial heart of ancient Iasos. Built over a fourth-century BCE civic square, its sixty-two by eighty-two meter marble plaza was framed by double-aisled Corinthian porticoes dedicated under Hadrian and Antoninus Pius in the one thirties CE, with a Late Hellenistic naiskos at its center. Beneath these shaded colonnades, merchants traded local marble and amphorae while hundreds of inscribed civic decrees recorded treaties, festivals, and benefactors in stone. Centuries later, Early Byzantine builders raised a fifth-century Christian basilica right across this paved court, and the brick-vaulted Tripartite Building rose beside its southeast corner before we reach the Agora's southern stoa.",
  },
  {
    id: 'ch04-bouleuterion',
    title: 'Bouleuterion (Council Hall)',
    era: '4th c. BCE – 1st c. CE',
    featureIds: ['bouleuterion'],
    waypointStart: 10.0,
    waypointEnd: 10.8,
    narrationText:
      "Just behind the southwest portico lies the Bouleuterion, the city's council hall. Founded in the fourth century BCE and remodeled in the first century CE, its stepped semicircular stone seating hosted Iasos's civic assembly and remains one of the best-preserved council houses on the Aegean coast.",
  },
  {
    id: 'ch05-south-agora',
    title: 'South Agora Precinct',
    era: '4th c. BCE – Roman',
    featureIds: ['south-agora'],
    waypointStart: 10.8,
    waypointEnd: 11.6,
    narrationText:
      'Immediately south opens the elongated South Agora sanctuary, built around a fourth-century BCE Hecatomnid temple and enclosed by Roman Imperial porticoes. Traditionally linked to Artemis Astias, its exact civic and sacred identity remains a lively debate among historians and archaeologists.',
  },
  {
    id: 'ch06-theatre',
    title: 'The Hillside Theatre',
    era: 'Hellenistic – 1887',
    featureIds: ['theatre'],
    waypointStart: 11.6,
    waypointEnd: 13.1,
    narrationText:
      'Carved directly into the eastern slope of the acropolis sits the Hellenistic Theatre, later adapted in Roman times for drama and civic assemblies overlooking the bay. Though much of its fine marble seating was stripped in eighteen eighty-seven to build quays in Istanbul, its stone cavea and retaining walls still command the hillside.',
  },
  {
    id: 'ch07-east-gate',
    title: 'East Gate, Walls & Zeus Precinct',
    era: '4th c. BCE – Byzantine',
    featureIds: ['east-gate', 'walls-peninsula', 'zeus-precinct'],
    waypointStart: 13.1,
    waypointEnd: 14.1,
    narrationText:
      'Descending to the East Gate, we pass the sacred precinct of Zeus Megistos and the fourth-century BCE peninsula fortification walls. Built in fitted ashlar and polygonal courses along the coastal ridges, these defences were repeatedly repaired in Late Antique and Byzantine times, with an Early Christian basilica rising nearby.',
  },
  {
    id: 'ch08-east-harbour',
    title: 'Eastern Harbour',
    era: 'Ancient – Medieval Trade',
    featureIds: ['harbour-east'],
    waypointStart: 14.1,
    waypointEnd: 15.1,
    narrationText:
      'Beyond the gate stretches the Eastern Harbour—a broad natural commercial anchorage where merchant vessels loaded famed Carian red-veined marble, olive oil, and salted fish for trade across the Roman and Byzantine Mediterranean.',
  },
  {
    id: 'ch09-acropolis-housing',
    title: 'Acropolis & Residential Terraces',
    era: 'Hellenistic – 13th c. CE',
    featureIds: ['acropolis-ridge', 'housing-se', 'housing-south'],
    waypointStart: 15.1,
    waypointEnd: 17.0,
    narrationText:
      'Climbing high above the rocky Acropolis summit, we look across residential quarters where Hellenistic and Roman courtyard houses step organically along olive-clad contours. In the Middle Ages, Byzantine builders crowned this very ridge with a fortified stone castle—the Kastron—watching over both bays and the surrounding gulf.',
  },
  {
    id: 'ch10-mosaics-house',
    title: 'House of the Mosaics (Villa I)',
    era: '1st c. BCE – 3rd c. CE',
    featureIds: ['mosaics-house'],
    waypointStart: 17.0,
    waypointEnd: 19.2,
    narrationText:
      'On the southern slope sits Villa One, known as the House of the Mosaics. First built in the late first century BCE around a columned peristyle courtyard, this prosperous Roman townhouse was richly renovated in the late second and third centuries with geometric and figured mosaic floors.',
  },
  {
    id: 'ch11-demeter',
    title: 'Sanctuary of Demeter and Kore',
    era: '4th c. BCE – 3rd c. CE',
    featureIds: ['demeter-kore'],
    waypointStart: 19.2,
    waypointEnd: 20.9,
    narrationText:
      'Just south of the residential terraces on the windswept tip of the peninsula lies the Sanctuary of Demeter and Kore, dedicated to the goddess of the harvest and her daughter Persephone. Enclosed within a stepped limestone temenos overlooking the Aegean, generations of Iasians gathered here from the Classical and Hellenistic centuries into the Roman era, dedicating thousands of terracotta figurines, lamps, and votive offerings along this sacred southern headland.',
  },
  {
    id: 'ch12-west-harbour',
    title: 'Western Harbour & Byzantine Tower',
    era: 'Hellenistic – Byzantine',
    featureIds: ['harbour-west', 'phase-late'],
    waypointStart: 20.9,
    waypointEnd: 22.8,
    narrationText:
      'Sweeping west from the headland, we glide over the sheltered Western Harbour—a five-hundred-seventy-five-meter basin enclosed by twin stone breakwaters and a fifty-four-meter sea entrance. In the Byzantine era, a formidable buttressed stone watchtower was erected on the eastern mole to guard the harbour chain—still standing dramatically in the water today.',
  },
  {
    id: 'ch13-finale',
    title: 'Explore Ancient Iasos',
    era: 'Interactive Free Exploration',
    featureIds: [],
    waypointStart: 22.8,
    waypointEnd: 27,
    narrationText:
      'As we return north toward the Bakdakhin Tomb for a final view across four millennia of history at Iasos, the peninsula is now yours to explore. Now get into Drone mode, fly over to the monuments and artifacts, walk inside the buildings, and listen to their stories.',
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

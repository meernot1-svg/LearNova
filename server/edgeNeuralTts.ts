import crypto from 'crypto';
import WebSocket from 'ws';

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WIN_EPOCH = 11644473600;
const CHROMIUM_FULL_VERSION = '143.0.3650.75';
const CHROMIUM_MAJOR = '143';
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;

const SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const SHA256_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a,
  0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];
const SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba,
  0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6,
  0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];
const SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const SHA256_ADJUSTMENT = 0xc9dc06a7;
const SHA256_BLOCK_CONSTANTS = [
  ...SHA256_ROUND_CONSTANTS.slice(0, 14),
  SHA256_ADJUSTMENT,
  ...SHA256_ROUND_CONSTANTS.slice(15),
];
const SHA256_SIGMA0_ADJ = 0x059c0b80;
const SHA256_SIGMA1_ADJ = 0x000b92c0;
const CS64_COEFFS: Array<[number, number]> = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];
const CS64_FACTOR = 0x82893933;
const CS64_ADJ0 = 0xf2f90b1a;
const CS64_ADJ1 = 0x0b1a0000;

const u32 = (n: number) => n >>> 0;
const rotr = (v: number, n: number) => u32((v >>> n) | (v << (32 - n)));
const rol16 = (v: number) => u32((v << 16) | (v >>> 16));
const mul = Math.imul;
const sigma0 = (v: number) => u32(rotr(v, 7) ^ rotr(v, 18) ^ (v >>> 3));
const sigma1 = (v: number) => u32(rotr(v, 17) ^ rotr(v, 19) ^ (v >>> 10));

function sha256Rounds(state: number[], words: number[], firstRound = 0): number[] {
  let [a, b, c, d, e, f, g, h] = state;
  const consts = firstRound === 14 ? SHA256_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
  for (let i = firstRound; i < 64; i++) {
    const s1 = u32(rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25));
    const ch = u32((e & f) ^ (~e & g));
    const t1 = u32(h + s1 + ch + consts[i] + words[i]);
    const s0 = u32(rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22));
    const maj = u32((a & b) ^ (a & c) ^ (b & c));
    const t2 = u32(s0 + maj);
    h = g;
    g = f;
    f = e;
    e = u32(d + t1);
    d = c;
    c = b;
    b = a;
    a = u32(t1 + t2);
  }
  return [a, b, c, d, e, f, g, h];
}

function expandSchedule(words: number[], firstWord = 16): void {
  for (let i = firstWord; i < 64; i++) {
    words.push(u32(sigma1(words[i - 2]) + words[i - 7] + sigma0(words[i - 15]) + words[i - 16]));
  }
}

function sha256Init(d: Buffer): number[] {
  const words = new Array<number>(14).fill(0);
  words.push((d[0] << 16) | (d[1] << 8) | d[2]);
  words.push(u32((d[3] << 24) | (d[4] << 16) | (d[5] << 8) | d[6]));
  for (let i = 16; i < 30; i++) {
    let val = SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) {
      const s1 = sigma1(words[i - 2]);
      val = u32(val + (i === 16 ? s1 ^ SHA256_SIGMA1_ADJ : s1));
    }
    if (i - 7 >= 14) val = u32(val + words[i - 7]);
    if (i - 15 >= 14) {
      const s0 = sigma0(words[i - 15]);
      val = u32(val + (i === 29 ? s0 ^ SHA256_SIGMA0_ADJ : s0));
    }
    words.push(val);
  }
  words.push(
    u32(
      sigma1(words[28]) +
        words[23] +
        sigma0(words[15]) +
        words[14] +
        SHA256_ADJUSTMENT -
        SHA256_ROUND_CONSTANTS[14]
    )
  );
  expandSchedule(words, 31);
  const working = sha256Rounds(SHA256_STATE, words, 14);
  return SHA256_INITIAL.map((x, idx) => u32(x + working[idx]));
}

function customSha256(data: Buffer): Buffer {
  const totalBytes = 57 + data.length;
  const rem = data.subarray(7);
  const padZeroLen = (55 - (totalBytes % 64) + 64) % 64;
  const padded = Buffer.concat([rem, Buffer.from([0x80]), Buffer.alloc(padZeroLen), Buffer.alloc(8)]);
  padded.writeBigUInt64BE(BigInt(totalBytes) * 8n, padded.length - 8);
  let state = sha256Init(data.subarray(0, 7));
  for (let off = 0; off < padded.length; off += 64) {
    const words: number[] = [];
    for (let j = 0; j < 16; j++) words.push(padded.readUInt32BE(off + j * 4));
    expandSchedule(words, 16);
    const working = sha256Rounds(state, words, 0);
    state = state.map((x, idx) => u32(x + working[idx]));
  }
  const out = Buffer.alloc(32);
  state.forEach((v, idx) => out.writeUInt32BE(v, idx * 4));
  return out;
}

function cs64Digest(data: Buffer, digest: Buffer): Buffer {
  const keyA = u32(digest.readUInt32LE(0) | 1);
  const keyB = u32(digest.readUInt32LE(4) | 1);
  const factors = [u32(mul(keyA, CS64_FACTOR)), u32(mul(keyB, CS64_FACTOR))];
  const terms: number[] = [];
  const offsets: number[] = [];
  CS64_COEFFS.forEach(([c, o], idx) => {
    terms.push(u32(mul(c, factors[idx % 2])));
    offsets.push(o);
  });
  const raw = Buffer.concat([Buffer.from([0]), data]);
  const padLen = (4 - (raw.length % 4)) % 4;
  const leBuf = Buffer.concat([raw, Buffer.alloc(padLen)]);
  const words: number[] = [];
  for (let i = 0; i < leBuf.length; i += 4) words.push(leBuf.readUInt32LE(i));
  if (words.length % 2 === 1) words.push(0);
  words.forEach((w, idx) => {
    let term = u32(mul(w, idx % 2 === 0 ? keyA : keyB));
    let offset = u32(mul(rol16(w), idx % 2 === 0 ? 0xef0569fb : 0xc31713db));
    if (idx === 0) {
      term = u32(term + mul(CS64_ADJ0, factors[0]));
      offset = u32(offset + CS64_ADJ1);
    }
    terms.push(term);
    offsets.push(offset);
  });
  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];
    let t = rol16(u32(offsets[i] + x));
    let q = u32(mul(t, 0x76f50f34));
    swapAcc = u32(swapAcc + u32(mul(rol16(q), 0xc3efea97) + q));
    t = rol16(u32(offsets[i + 1] + y));
    q = u32(mul(t, 0x1881ce3c));
    swapLast = u32(mul(rol16(q), 0x35bd1ec9) + q);
    swapAcc = u32(swapAcc + swapLast);
    state = u32(mul(state, keyA) + x);
    state = u32(mul(rol16(state), 0xcf98b111));
    state = u32(mul(rol16(state), 0x87085b9f));
    state = u32(mul(rol16(state), 0x12ceb96d));
    state = u32(mul(rol16(state), 0x257e1d83));
    acc = u32(acc + state);
    t = u32(mul(state, keyB) + y);
    t = u32(mul(rol16(t), 0xa27416f5));
    t = u32(mul(rol16(t), 0xd38396ff));
    state = u32(mul(rol16(u32(mul(rol16(t), 0x7c932b89))), 0xbfa49f69));
    acc = u32(acc + state);
  }
  const out = Buffer.alloc(8);
  out.writeUInt32LE(u32(swapLast ^ state), 0);
  out.writeUInt32LE(u32(swapAcc ^ acc), 4);
  return out;
}

function generateSecMsGecV2(clockSkewSec = 0): string {
  let ticks = Math.floor(Date.now() / 1000 + clockSkewSec) + WIN_EPOCH;
  ticks -= ticks % 300;
  const data = Buffer.from((BigInt(ticks) * 10000000n).toString() + TRUSTED_CLIENT_TOKEN, 'ascii');
  const sha = customSha256(data);
  const cs = cs64Digest(data, sha);
  return `${cs.toString('hex').toUpperCase()}-${sha.toString('hex').toUpperCase()}`;
}

function edgeDateString(): string {
  const d = new Date();
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days[d.getUTCDay()]} ${mons[d.getUTCMonth()]} ${pad(d.getUTCDate())} ${d.getUTCFullYear()} ${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

function escapeXmlText(text: string): string {
  // Remove control chars rejected by Edge Speech SSML parser, then escape XML entities
  const cleaned = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Collision-free Sindhi (سنڌي) -> Urdu (اردو) phonetic mapper.
 * Uses Private Use Area placeholders so Sindhi ڪ [k], ک [kʰ], ه/ھ [h], and aspirated digraphs
 * never collide with each other when transforming text for Urdu neural or Google TTS engines.
 */
export function sindhiToUrduPhonetic(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  const K = '\uE001';
  const KH = '\uE002';
  const H = '\uE003';
  const ASP = '\uE004';

  // Step 1: Disambiguate consonants and aspirated digraphs first
  s = s
    .replace(/گ[هھ]/g, `گ${ASP}`)
    .replace(/ج[هھ]/g, `ج${ASP}`)
    .replace(/ڙ[هھ]/g, `ڑ${ASP}`)
    .replace(/ب[هھ]/g, `ب${ASP}`)
    .replace(/پ[هھ]/g, `پ${ASP}`)
    .replace(/ت[هھ]/g, `ت${ASP}`)
    .replace(/د[هھ]/g, `د${ASP}`)
    .replace(/ٽ[هھ]/g, `ٹ${ASP}`)
    .replace(/ڊ[هھ]/g, `ڈ${ASP}`)
    .replace(/ک/g, KH)
    .replace(/ڪ/g, K)
    .replace(/ڙ/g, 'ڑ')
    .replace(/ڀ/g, `ب${ASP}`)
    .replace(/ڌ/g, `د${ASP}`)
    .replace(/ڍ/g, `ڈ${ASP}`)
    .replace(/ڃ/g, 'نج')
    .replace(/ڱ/g, 'نگ')
    .replace(/ڇ/g, `چ${ASP}`)
    .replace(/ڄ/g, 'ج')
    .replace(/ڳ/g, 'گ')
    .replace(/ٻ/g, 'ب')
    .replace(/ڏ/g, 'ڈ')
    .replace(/ٺ/g, `ٹ${ASP}`)
    .replace(/ڻ/g, 'ن')
    .replace(/ڦ/g, `پ${ASP}`)
    .replace(/ٿ/g, `ت${ASP}`)
    .replace(/ٽ/g, 'ٹ')
    .replace(/ڊ/g, 'ڈ')
    .replace(/[هھ]/g, H)
    .replace(/يءَ/g, 'ی')
    .replace(/وءِ/g, 'وئے')
    .replace(/ءَ/g, '')
    .replace(/ي/g, 'ی');

  // Step 2: Word-level Sindhi vowel disambiguation (matching both final ن and ں)
  s = s
    .replace(/۽/g, 'اَئیں')
    .replace(/۾/g, 'میں')
    .replace(new RegExp(`آ${H}ی[اآ][نں]`, 'g'), 'آہیاں')
    .replace(new RegExp(`آ${H}ی[نں]`, 'g'), 'آہیں')
    .replace(new RegExp(`آ${H}[نں](?![\\u0621-\\u06D2])`, 'g'), 'آہِن')
    .replace(new RegExp(`آ${H}ی`, 'g'), 'آہے')
    .replace(/اَ*سا[نں]/g, 'اَساں')
    .replace(new RegExp(`تو${H}ا[نں]`, 'g'), 'تُوہاں')
    .replace(new RegExp(`من${H}نجو`, 'g'), `مُن${ASP}نجو`)
    .replace(new RegExp(`من${H}نجی`, 'g'), `مُن${ASP}نجے`)
    .replace(new RegExp(`من${H}نجا`, 'g'), `مُن${ASP}نجا`)
    .replace(new RegExp(`تن${H}نجو`, 'g'), `تُن${ASP}نجو`)
    .replace(new RegExp(`تن${H}نجی`, 'g'), `تُن${ASP}نجے`)
    .replace(new RegExp(`تن${H}نجا`, 'g'), `تُن${ASP}نجا`)
    .replace(new RegExp(`پن${H}نجو`, 'g'), `پَن${ASP}نجو`)
    .replace(new RegExp(`پن${H}نجی`, 'g'), `پَن${ASP}نجے`)
    .replace(new RegExp(`پن${H}نجا`, 'g'), `پَن${ASP}نجا`)
    .replace(new RegExp(`پڑ[${H}${ASP}]ائی`, 'g'), 'پَڑھائی')
    .replace(new RegExp(`${H}تی`, 'g'), 'ہِتے')
    .replace(new RegExp(`${H}تا[نں]`, 'g'), 'ہِتاں')
    .replace(new RegExp(`${H}جی`, 'g'), 'ہُجے')
    .replace(new RegExp(`(^|\\s)${H}ی(?=\\s|$|[.!?،؟])`, 'g'), '$1ہی')
    .replace(new RegExp(`(^|\\s)${H}و(?=\\s|$|[.!?،؟])`, 'g'), '$1ہُو')
    .replace(new RegExp(`(^|\\s)${H}${K}(?=\\s|$|[.!?،؟])`, 'g'), `$1ہِ${K}`)
    .replace(new RegExp(`${K}یئ[نں]`, 'g'), 'کِئیں')
    .replace(new RegExp(`${K}ت${ASP}ی`, 'g'), 'کِتھے')
    .replace(new RegExp(`${K}${H}ڑو`, 'g'), 'کیہڑو')
    .replace(new RegExp(`${K}${H}ڑی`, 'g'), 'کیہڑے')
    .replace(new RegExp(`${K}${H}ڑا`, 'g'), 'کیہڑا')
    .replace(new RegExp(`${K}ج[${H}${ASP}]{1,2}`, 'g'), 'کُجھ')
    .replace(new RegExp(`ٹ${H}ا${H}ی`, 'g'), 'ٹاہے')
    .replace(new RegExp(`سگ${ASP}ی[نں]`, 'g'), 'سَگھِیں')
    .replace(new RegExp(`سگ${ASP}ی`, 'g'), 'سَگھے')
    .replace(new RegExp(`سگ${ASP}[نں]`, 'g'), 'سَگھَن')
    .replace(new RegExp(`گڈجی`, 'g'), 'گَڈجی')
    .replace(new RegExp(`(^|\\s)گڈ(?=\\s|$|[.!?،؟])`, 'g'), '$1گَڈ')
    .replace(new RegExp(`(^|\\s)اج(?=\\s|$|[.!?،؟])`, 'g'), '$1اَج')
    .replace(new RegExp(`(^|\\s)ب${ASP}(?=\\s|$|[.!?،؟])`, 'g'), '$1بُدھ')
    .replace(new RegExp(`(^|\\s)سب${ASP}(?=\\s|$|[.!?،؟])`, 'g'), '$1سبھ')
    .replace(new RegExp(`(^|\\s)ڈس(?=\\s|$|[.!?،؟])`, 'g'), '$1ڈِس')
    .replace(new RegExp(`(^|\\s)${K}ر(?=\\s|$|[.!?،؟])`, 'g'), '$1کَر')
    .replace(new RegExp(`(^|\\s)${KH}ی(?=\\s|$|[.!?،؟])`, 'g'), '$1کھے')
    .replace(new RegExp(`(^|\\s)${KH}ا[نں](?=\\s|$|[.!?،؟])`, 'g'), '$1کھاں')
    .replace(new RegExp(`تو${KH}ی`, 'g'), 'توکھے')
    .replace(new RegExp(`مو[نں]${KH}ی`, 'g'), 'مونکھے')
    .replace(new RegExp(`ا[نں]${KH}ی`, 'g'), 'انکھے')
    .replace(/(^|\s)جی(?=\s|$|[.!?،؟])/g, '$1جے')
    .replace(/(^|\s)تی(?=\s|$|[.!?،؟])/g, '$1تے')
    .replace(/(^|\s)سی(?=\s|$|[.!?،؟])/g, '$1سے')
    .replace(new RegExp(`(^|\\s)ب${H}(?=\\s|$|[.!?،؟])`, 'g'), '$1بَہ')
    .replace(new RegExp(`(^|\\s)ت[${H}${ASP}](?=\\s|$|[.!?،؟])`, 'g'), '$1تَہ')
    .replace(new RegExp(`گال${H}{1,2}`, 'g'), `گال${ASP}`)
    .replace(new RegExp(`بول${H}{1,2}`, 'g'), `بُول${ASP}`)
    .replace(new RegExp(`سا${H}{1,2}(?=\\s|$|[.!?،؟])`, 'g'), `سا${H}`)
    .replace(new RegExp(`([\\u0621-\\u06D2])${H}${H}(?=\\s|$|[.!?،؟])`, 'g'), `$1${ASP}`)
    .replace(new RegExp(`بُ?د${ASP}`, 'g'), `بُد${ASP}`)
    .replace(new RegExp(`بُ?د${ASP}اءِ?`, 'g'), `بُد${ASP}اءِ`)
    .replace(new RegExp(`پچ${ASP}یو`, 'g'), `پُچ${ASP}یو`)
    .replace(new RegExp(`${KH}لندی`, 'g'), `${K}ِ${ASP}لَندے`)
    .replace(new RegExp(`${KH}لندا`, 'g'), `${K}ِ${ASP}لَندا`)
    .replace(new RegExp(`(^|\\s)چیو(?=\\s|$|[.!?،؟:؛])`, 'g'), '$1چَیو')
    .replace(new RegExp(`ورانیو`, 'g'), 'وَرانیو')
    .replace(new RegExp(`ڈ${KH}یو`, 'g'), `ڈُ${KH}یو`)
    .replace(new RegExp(`ڈ${KH}ی`, 'g'), `ڈُ${KH}ی`)
    .replace(new RegExp(`وج${ASP}ی`, 'g'), `وِج${ASP}ی`)
    .replace(new RegExp(`وج${ASP}و`, 'g'), `وِج${ASP}و`)
    .replace(new RegExp(`${H}لندس`, 'g'), 'ہَلَندُس')
    .replace(new RegExp(`${K}ندس`, 'g'), `${K}َندُس`)
    .replace(new RegExp(`ر${H}نمائی`, 'g'), 'رَہنُمائی')
    .replace(new RegExp(`${H}لیو`, 'g'), 'ہَلیو')
    .replace(new RegExp(`وئی[نں]`, 'g'), 'وَئِیں')
    .replace(new RegExp(`${K}یڈا[نں]${H}ن`, 'g'), `${K}یڈان${ASP}ن`)
    .replace(new RegExp(`و[ٹت]${ASP}و[نں]`, 'g'), `وَٹ${ASP}وں`)
    .replace(new RegExp(`(^|\\s)و[ٹت]${ASP}(?=\\s|$|[.!?،؟])`, 'g'), `$1وَٹ${ASP}`)
    .replace(new RegExp(`مٹ${ASP}ی`, 'g'), `مِٹ${ASP}ی`)
    .replace(new RegExp(`مٹ${ASP}و`, 'g'), `مِٹ${ASP}و`)
    .replace(new RegExp(`چھڈی`, 'g'), `چ${ASP}ڈی`)
    .replace(/شروعات/g, 'شُروعات')
    .replace(/مزیدار/g, 'مَزیدار')
    .replace(/شاگرد/g, 'شاگِرد')
    .replace(/اسٹڈی/g, 'اِسٹَڈی')
    .replace(/اسٹوڈیو/g, 'اِسٹوڈیو')
    .replace(/پیپر/g, 'پیپَر')
    .replace(/سوالن/g, 'سَوالَن')
    .replace(/ٹیسٹن/g, 'ٹیسٹَن')
    .replace(/فیچر/g, 'فیچَر')
    .replace(/سمجھائیندس/g, 'سَمجھائِیندُس')
    .replace(/سمجھے/g, 'سَمجھے')
    .replace(/سمجھ/g, 'سَمجھ')
    .replace(/سولی/g, 'سَولی')
    .replace(/سولو/g, 'سَولو')
    .replace(/سولائی/g, 'سَولائی')
    .replace(new RegExp(`پ${K}و`, 'g'), `پَ${K}و`)
    .replace(new RegExp(`پ${K}ی`, 'g'), `پَ${K}ی`)
    .replace(/امتحان/g, 'اِمتحان')
    .replace(new RegExp(`فز${K}س`, 'g'), `فِزِ${K}س`)
    .replace(new RegExp(`${K}یمسٹری`, 'g'), `${K}یمِسٹری`)
    .replace(/بائیو\s*لاجی/g, 'بائیو لوجی')
    .replace(new RegExp(`مائ[یِ]?${K}`, 'g'), `مائِی${K}`)
    .replace(new RegExp(`ود${ASP}ی${K}`, 'g'), `وَد${ASP}یک`)
    .replace(new RegExp(`ننڊ${ASP}و|ننڈ${ASP}و`, 'g'), `نَنڈ${ASP}و`)
    .replace(/تجربا/g, 'تَجرِبا')
    .replace(/تجربو/g, 'تَجرِبو')
    .replace(/سائین/g, 'سائِیں')
    .replace(/پنج/g, 'پَنج')
    .replace(/لومی/g, 'لُومی')
    .replace(/لرن نووا/g, 'لَرن نُووا');

  // Step 3: Materialize final Urdu characters cleanly
  return s
    .replace(new RegExp(K, 'g'), 'ک')
    .replace(new RegExp(KH, 'g'), 'کھ')
    .replace(new RegExp(H, 'g'), 'ہ')
    .replace(new RegExp(ASP, 'g'), 'ھ');
}

/**
 * Normalizes stray English STEM/app words, chemical formulas, symbols, and punctuation
 * into pure Urdu or Sindhi script so TTS pronounces every word naturally without accent shifts.
 */
export function normalizeSouthAsianTtsText(raw: string, isSindhi: boolean): string {
  let out = raw
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[*_`#>|~]+/g, ' ')
    .replace(/\s*[—–·•]+\s*/g, '، ')
    .replace(/\s+/g, ' ')
    .trim();

  const commonMap: Array<[RegExp, string]> = [
    [/\bLearNova\b/gi, isSindhi ? 'لرن نووا' : 'لَرن نُووا'],
    [/\bLumi\b/gi, isSindhi ? 'لومي' : 'لُومی'],
    [/\bPhysics\b/gi, isSindhi ? 'فزڪس' : 'فِزِکس'],
    [/\bChemistry\b/gi, isSindhi ? 'ڪيمسٽري' : 'کیمِسٹری'],
    [/\bBiology\b/gi, isSindhi ? 'بائيو لاجي' : 'بایو لوجی'],
    [/\bMath(?:ematics)?\b/gi, 'ریاضی'],
    [/\bComputer Science\b/gi, isSindhi ? 'ڪمپيوٽر سائنس' : 'کمپیوٹر سائنس'],
    [/\bScience\b/gi, isSindhi ? 'سائنس' : 'سائنس'],
    [/\bNewton\b/gi, isSindhi ? 'نيوٽن' : 'نیوٹن'],
    [/\bGravity\b/gi, isSindhi ? 'گريوٽي' : 'گریوٹی'],
    [/\bQuiz\b/gi, isSindhi ? 'ڪوئز' : 'کُوئز'],
    [/\bMCQs\b/gi, isSindhi ? 'ايم سي ڪيوز' : 'ایم سی کیوز'],
    [/\bMCQ\b/gi, isSindhi ? 'ايم سي ڪيو' : 'ایم سی کیو'],
    [/\bPDF\b/gi, isSindhi ? 'پي ڊي ايف' : 'پی ڈی ایف'],
    [/\bXP\b/g, isSindhi ? 'پوائنٽس' : 'پوائنٹس'],
    [/\bpH\b/g, isSindhi ? 'پي ايچ' : 'پی ایچ'],
    [/\b3D\b/gi, isSindhi ? 'ٿري ڊي' : 'تھری ڈی'],
    [/\bAI\b/g, isSindhi ? 'اي آءِ' : 'اے آئی'],
    [/\bH2O\b/g, isSindhi ? 'ايڇ ٽو او' : 'ایچ ٹو او'],
    [/\bCO2\b/g, isSindhi ? 'ڪاربان ڊاءِ آڪسائيڊ' : 'کاربن ڈائی آکسائیڈ'],
    [/\bO2\b/g, isSindhi ? 'آڪسيجن' : 'آکسیجن'],
    [/\bNaCl\b/g, isSindhi ? 'سوڊيم ڪلورائيڊ' : 'سوڈیم کلورائیڈ'],
    [/\bFormula Studio\b/gi, isSindhi ? 'فارمولا روم' : 'فارمولا اِسٹوڈیو'],
    [/\bDashboard\b/gi, isSindhi ? 'ڊيش بورڊ' : 'ڈیش بورڈ'],
    [/\bViva\b/gi, isSindhi ? 'زباني امتحان' : 'وائی وا'],
    [/\bMic\b/gi, isSindhi ? 'مائيڪ' : 'مائیک'],
    [/\bOK\b/gi, isSindhi ? 'ٺيڪ آهي' : 'ٹھیک ہے'],
    [/\bHello\b/gi, isSindhi ? 'سلام' : 'ہیلو'],
    [/\bHi\b/gi, isSindhi ? 'سلام' : 'ہائے'],
    [/\bYaar\b/gi, isSindhi ? 'يار' : 'یار'],
    [/\bShabash\b/gi, 'شاباش'],
    [/(\d+)\s*%/g, isSindhi ? '$1 فيصد' : '$1 فیصد'],
    [/ہاہاہا|هاهاها/g, isSindhi ? 'ها ها ها!' : 'ہا ہا ہا!'],
  ];

  for (const [pattern, replacement] of commonMap) {
    out = out.replace(pattern, replacement);
  }
  if (!isSindhi) {
    out = out
      .replace(/لرن نووا/g, 'لَرن نُووا')
      .replace(/لومی/g, 'لُومی')
      .replace(/فزکس/g, 'فِزِکس')
      .replace(/کیمسٹری/g, 'کیمِسٹری')
      .replace(/اسٹڈی/g, 'اِسٹَڈی')
      .replace(/اسٹوڈیو/g, 'اِسٹوڈیو')
      .replace(/امتحان/g, 'اِمتحان');
  }
  return out.replace(/\s+/g, ' ').trim();
}

const ROMAN_URDU_MAP: Record<string, string> = {
  salam: 'سلام',
  assalam: 'السلام',
  alaikum: 'علیکم',
  yaar: 'یار',
  dost: 'دوست',
  bhai: 'بھائی',
  oye: 'اوئے',
  arre: 'ارے',
  haan: 'ہاں',
  nahi: 'نہیں',
  nahin: 'نہیں',
  main: 'میں',
  mein: 'میں',
  hoon: 'ہوں',
  hun: 'ہوں',
  hai: 'ہے',
  hain: 'ہیں',
  ho: 'ہو',
  tha: 'تھا',
  thi: 'تھی',
  the: 'تھے',
  tum: 'تم',
  tumhara: 'تمہارا',
  tumhari: 'تمہاری',
  tumhare: 'تمہارے',
  tera: 'تیرا',
  teri: 'تیری',
  tere: 'تیرے',
  mera: 'میرا',
  meri: 'میری',
  mere: 'میرے',
  hamara: 'ہمارا',
  hamari: 'ہماری',
  hamare: 'ہمارے',
  hum: 'ہم',
  aap: 'آپ',
  kya: 'کیا',
  kaise: 'کیسے',
  kaisa: 'کیسا',
  kaisi: 'کیسی',
  kyun: 'کیوں',
  kyunki: 'کیونکہ',
  kab: 'کب',
  kahan: 'کہاں',
  yahan: 'یہاں',
  wahan: 'وہاں',
  idhar: 'ادھر',
  udhar: 'ادھر',
  aur: 'اور',
  par: 'پر',
  se: 'سے',
  ko: 'کو',
  ka: 'کا',
  ke: 'کے',
  ki: 'کی',
  bhi: 'بھی',
  hi: 'ہی',
  toh: 'تو',
  agar: 'اگر',
  lekin: 'لیکن',
  magar: 'مگر',
  ab: 'اب',
  abhi: 'ابھی',
  phir: 'پھر',
  tab: 'تب',
  jab: 'جب',
  jis: 'جس',
  kisi: 'کسی',
  koi: 'کوئی',
  kuch: 'کچھ',
  sab: 'سب',
  sabse: 'سب سے',
  yeh: 'یہ',
  ye: 'یہ',
  woh: 'وہ',
  wo: 'وہ',
  is: 'اس',
  us: 'اس',
  in: 'ان',
  un: 'ان',
  apna: 'اپنا',
  apne: 'اپنے',
  apni: 'اپنی',
  saath: 'ساتھ',
  sath: 'ساتھ',
  acha: 'اچھا',
  achha: 'اچھا',
  theek: 'ٹھیک',
  mast: 'مست',
  zabardast: 'زبردست',
  kamaal: 'کمال',
  shukriya: 'شکریہ',
  madad: 'مدد',
  padhai: 'پڑھائی',
  parhai: 'پڑھائی',
  padho: 'پڑھو',
  parho: 'پڑھو',
  sawal: 'سوال',
  jawab: 'جواب',
  chalo: 'چلو',
  aao: 'آؤ',
  jaldi: 'جلدی',
  turant: 'فوراً',
  bilkul: 'بالکل',
  aasan: 'آسان',
  asaan: 'آسان',
  mushkil: 'مشکل',
  samjho: 'سمجھو',
  samjhao: 'سمجھاؤ',
  samjhaunga: 'سمجھاؤں گا',
  samajh: 'سمجھ',
  dekho: 'دیکھو',
  dekh: 'دیکھ',
  karo: 'کرو',
  karein: 'کریں',
  karenge: 'کریں گے',
  karke: 'کرکے',
  karna: 'کرنا',
  kar: 'کر',
  sakte: 'سکتے',
  sakta: 'سکتا',
  sakti: 'سکتی',
  mil: 'مل',
  batao: 'بتاؤ',
  bata: 'بتا',
  suno: 'سنو',
  sun: 'سن',
  galtiyon: 'غلطیوں',
  galti: 'غلطی',
  baat: 'بات',
  waqt: 'وقت',
  kaam: 'کام',
  shuru: 'شروع',
  tayari: 'تیاری',
  imtihan: 'امتحان',
  khush: 'خوش',
  aaj: 'آج',
  kal: 'کل',
  pehle: 'پہلے',
  baad: 'بعد',
  sirf: 'صرف',
  bohot: 'بہت',
  bahut: 'بہت',
  zyada: 'زیادہ',
  seekho: 'سیکھو',
  seekhein: 'سیکھیں',
  likho: 'لکھو',
  daalo: 'ڈالو',
  bana: 'بنا',
  banao: 'بناؤ',
  jaise: 'جیسے',
  jaisa: 'جیسا',
  saamne: 'سامنے',
  pakka: 'پکا',
  pukka: 'پکا',
  haal: 'حال',
  hal: 'حل',
  behtar: 'بہتر',
  behtareen: 'بہترین',
  dono: 'دونوں',
  poore: 'پورے',
  poora: 'پورا',
  pooch: 'پوچھ',
  poochho: 'پوچھو',
  pao: 'پاؤ',
  dunga: 'دوں گا',
  dega: 'دے گا',
  raha: 'رہا',
  rahi: 'رہی',
  rahe: 'رہے',
  jaoge: 'جاؤ گے',
  chala: 'چلا',
  ghooma: 'گھوما',
  badal: 'بدل',
  jor: 'جوڑ',
  daba: 'دبا',
  likhe: 'لکھے',
  haath: 'ہاتھ',
  awaaz: 'آواز',
  pyari: 'پیاری',
  khamosh: 'خاموش',
  ghaib: 'غائب',
  tension: 'ٹینشن',
  masla: 'مسئلہ',
  matlab: 'مطلب',
  samjha: 'سمجھا',
  bhaijaan: 'بھائی جان',
  shabash: 'شاباش',
  waah: 'واہ',
  chalein: 'چلیں',
  nikal: 'نکل',
  phor: 'پھوڑ',
  denge: 'دیں گے',
  lenge: 'لیں گے',
  doston: 'دوستوں',
  yehi: 'یہی',
  wahi: 'وہی',
  kaisee: 'کیسی',
};

/**
 * Converts common Roman Urdu vocabulary into Urdu script so Urdu neural voices
 * read Roman Urdu authentically instead of with an English pronunciation.
 */
export function romanUrduToUrduPhonetic(raw: string): string {
  return raw
    .replace(/\s*[—–]+\s*/g, '، ')
    .replace(/\b[A-Za-z]+\b/g, (word) => {
      const mapped = ROMAN_URDU_MAP[word.toLowerCase()];
      return mapped || word;
    });
}

let clockSkewSeconds = 0;

function splitTextIntoChunks(text: string, maxLen = 1400): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxLen) return [normalized];

  const segments = normalized.split(/(?<=[۔!?.,،\n])\s+/);
  const chunks: string[] = [];
  let current = '';
  for (const seg of segments) {
    const s = seg.trim();
    if (!s) continue;
    if ((current ? current.length + 1 : 0) + s.length <= maxLen) {
      current = current ? `${current} ${s}` : s;
    } else {
      if (current) chunks.push(current);
      if (s.length <= maxLen) {
        current = s;
      } else {
        for (let i = 0; i < s.length; i += maxLen) {
          chunks.push(s.slice(i, i + maxLen));
        }
        current = '';
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function synthesizeEdgeChunk(
  voice: string,
  xmlLang: string,
  pitch: string,
  rate: string,
  volume: string,
  text: string,
  timeoutMs = 7500
): Promise<Buffer> {
  const connId = crypto.randomUUID().replace(/-/g, '');
  const reqId = crypto.randomUUID().replace(/-/g, '');
  const muid = crypto.randomBytes(16).toString('hex').toUpperCase();
  const gec = generateSecMsGecV2(clockSkewSeconds);
  const url =
    `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
    `&ConnectionId=${connId}` +
    `&Sec-MS-GEC=${gec}` +
    `&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;

  return new Promise<Buffer>((resolve, reject) => {
    let settled = false;
    const ws = new WebSocket(url, {
      headers: {
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'Accept-Encoding': 'gzip, deflate, br, zstd',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: `muid=${muid};`,
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR}.0.0.0`,
      },
    });

    const audioChunks: Buffer[] = [];
    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      reject(err);
    };

    const timer = setTimeout(() => {
      finishErr(new Error(`Edge TTS timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    ws.on('open', () => {
      const ts = edgeDateString();
      ws.send(
        `X-Timestamp:${ts}\r\n` +
          `Content-Type:application/json; charset=utf-8\r\n` +
          `Path:speech.config\r\n\r\n` +
          `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"true","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`
      );
      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${xmlLang}'>` +
        `<voice name='${voice}'>` +
        `<prosody pitch='${pitch}' rate='${rate}' volume='${volume}'>${escapeXmlText(text)}</prosody>` +
        `</voice></speak>`;
      ws.send(
        `X-RequestId:${reqId}\r\n` +
          `Content-Type:application/ssml+xml\r\n` +
          `X-Timestamp:${ts}Z\r\n` +
          `Path:ssml\r\n\r\n` +
          ssml
      );
    });

    ws.on('message', (data, isBinary) => {
      if (settled) return;
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        if (buf.length < 2) return;
        const headerLen = buf.readUInt16BE(0);
        if (buf.length > 2 + headerLen) {
          const headerText = buf.subarray(2, 2 + headerLen).toString('utf8');
          if (headerText.includes('Path:audio')) {
            audioChunks.push(buf.subarray(2 + headerLen));
          }
        }
      } else {
        const msg = data.toString();
        if (msg.includes('Path:turn.end')) {
          settled = true;
          clearTimeout(timer);
          try {
            ws.close();
          } catch {}
          const merged = Buffer.concat(audioChunks);
          if (merged.length < 128) {
            reject(new Error('Edge TTS returned empty audio stream'));
          } else {
            resolve(merged);
          }
        }
      }
    });

    ws.on('unexpected-response', (_req, res) => {
      const serverDate = res.headers?.date;
      if (res.statusCode === 403 && serverDate) {
        const parsed = Date.parse(serverDate);
        if (!Number.isNaN(parsed)) {
          clockSkewSeconds = parsed / 1000 - Date.now() / 1000;
        }
      }
      finishErr(new Error(`Edge TTS HTTP ${res.statusCode}`));
    });

    ws.on('close', (code) => {
      if (!settled) {
        finishErr(new Error(`Edge TTS socket closed (${code})`));
      }
    });

    ws.on('error', (err) => {
      finishErr(err instanceof Error ? err : new Error(String(err)));
    });
  });
}

export async function synthesizeEdgeNeuralTts(options: {
  text: string;
  voiceName: string;
  isSindhi: boolean;
  isUrdu: boolean;
  isRomanUrdu: boolean;
}): Promise<{ audioBase64: string; mimeType: string; voiceName: string; provider: string } | null> {
  const { text, voiceName, isSindhi, isUrdu, isRomanUrdu } = options;
  const isSouthAsian = isSindhi || isUrdu || isRomanUrdu;

  let spokenText = text
    .replace(/\.\.\.+|…+/g, ' ')
    .replace(/\s*[—–]+\s*/g, isSouthAsian ? '، ' : ', ')
    .replace(/([!؟?۔.,،])\s*[،,]+/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  if (isSindhi) {
    spokenText = sindhiToUrduPhonetic(spokenText);
  } else if (isRomanUrdu && !/[\u0600-\u06FF]/.test(spokenText)) {
    spokenText = romanUrduToUrduPhonetic(spokenText);
  }
  if (!spokenText) return null;

  const isLumiVoice = voiceName === 'Puck';
  const isFemaleVoice = voiceName === 'Kore' || voiceName === 'Zephyr';

  const primaryVoice: string = isSouthAsian
    ? isFemaleVoice
      ? 'Microsoft Server Speech Text to Speech Voice (ur-IN, GulNeural)'
      : 'Microsoft Server Speech Text to Speech Voice (ur-IN, SalmanNeural)'
    : isFemaleVoice
      ? 'Microsoft Server Speech Text to Speech Voice (en-US, AvaMultilingualNeural)'
      : 'Microsoft Server Speech Text to Speech Voice (en-US, GuyNeural)';

  const fallbackVoice: string = isSouthAsian
    ? isFemaleVoice
      ? 'Microsoft Server Speech Text to Speech Voice (ur-PK, UzmaNeural)'
      : 'Microsoft Server Speech Text to Speech Voice (ur-PK, AsadNeural)'
    : 'Microsoft Server Speech Text to Speech Voice (en-US, AndrewMultilingualNeural)';

  const xmlLang = isSouthAsian ? 'ur-IN' : 'en-US';

  const pitch = isLumiVoice
    ? '+52%'
    : voiceName === 'Charon'
      ? '-2Hz'
      : voiceName === 'Fenrir'
        ? '+4Hz'
        : '+8Hz';
  const rate = isLumiVoice
    ? isSindhi
      ? '+32%'
      : '+35%'
    : isSindhi
      ? '+6%'
      : '+8%';
  const volume = isLumiVoice ? '+15%' : '+6%';

  const chunks = splitTextIntoChunks(spokenText, 1200);
  if (chunks.length === 0) return null;

  const synthesizeAllWithVoice = async (edgeVoice: string): Promise<Buffer> => {
    const voiceLang = edgeVoice.includes('(ur-IN,')
      ? 'ur-IN'
      : edgeVoice.includes('(ur-PK,')
        ? 'ur-PK'
        : xmlLang;
    const buffers: Buffer[] = [];
    for (let i = 0; i < chunks.length; i += 2) {
      const batch = chunks.slice(i, i + 2);
      const batchBufs = await Promise.all(
        batch.map(async (chunk) => {
          try {
            return await synthesizeEdgeChunk(edgeVoice, voiceLang, pitch, rate, volume, chunk, 7000);
          } catch {
            // Automatic single fast retry on transient Edge WS 1006 / 403 skew update
            return await synthesizeEdgeChunk(edgeVoice, voiceLang, pitch, rate, volume, chunk, 7000);
          }
        })
      );
      buffers.push(...batchBufs);
    }
    return Buffer.concat(buffers);
  };

  let mp3: Buffer;
  let usedVoice = primaryVoice;
  try {
    mp3 = await synthesizeAllWithVoice(primaryVoice);
  } catch (primaryErr) {
    if (fallbackVoice !== primaryVoice) {
      try {
        mp3 = await synthesizeAllWithVoice(fallbackVoice);
        usedVoice = fallbackVoice;
      } catch {
        if (isSouthAsian) {
          const thirdVoice = 'Microsoft Server Speech Text to Speech Voice (ur-IN, GulNeural)';
          mp3 = await synthesizeAllWithVoice(thirdVoice);
          usedVoice = thirdVoice;
        } else {
          throw primaryErr;
        }
      }
    } else {
      throw primaryErr;
    }
  }

  if (mp3.length < 128) return null;
  const shortTag = usedVoice.includes('AsadNeural')
    ? 'edge-tts-asad'
    : usedVoice.includes('UzmaNeural')
      ? 'edge-tts-uzma'
      : usedVoice.includes('SalmanNeural')
        ? 'edge-tts-salman'
        : usedVoice.includes('GulNeural')
          ? 'edge-tts-gul'
          : usedVoice.includes('AndrewMultilingualNeural')
            ? 'edge-tts-andrew'
            : usedVoice.includes('AvaMultilingualNeural')
              ? 'edge-tts-ava'
              : 'edge-tts-guy';

  return {
    audioBase64: mp3.toString('base64'),
    mimeType: 'audio/mpeg',
    voiceName,
    provider: shortTag,
  };
}

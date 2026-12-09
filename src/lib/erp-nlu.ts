// NLU, Banglish/Bengali Normalization, Fuzzy Matching & Intent/Slot Parser for RegardsGarmentsERP

export type ErpDomain =
  | 'buyers'
  | 'buyerBrands'
  | 'buyingAgents'
  | 'suppliers'
  | 'workOrders'
  | 'purchaseOrders'
  | 'sales'
  | 'shipments'
  | 'styles'
  | 'fabricBom'
  | 'setBreakdowns'
  | 'costing'
  | 'poBreakdowns'
  | 'jobCombine'
  | 'cuttingLimit'
  | 'productionLines'
  | 'cutting'
  | 'sewing'
  | 'finishing'
  | 'rejections'
  | 'production'
  | 'employees'
  | 'salary'
  | 'attendance'
  | 'leave'
  | 'manpowerBudget'
  | 'manpowerRequisition'
  | 'approvalGroups'
  | 'garmentParts'
  | 'seasons'
  | 'productTypes'
  | 'jobSerialFormat'
  | 'accounting'
  | 'vouchers'
  | 'exportLc'
  | 'salarySheet'
  | 'overview';

export type ErpField =
  | 'name'
  | 'code'
  | 'email'
  | 'phone'
  | 'contact'
  | 'country'
  | 'incoterms'
  | 'status'
  | 'salary'
  | 'bank'
  | 'card'
  | 'bloodGroup'
  | 'gender'
  | 'nid'
  | 'joiningDate'
  | 'department'
  | 'designation'
  | 'section'
  | 'qty'
  | 'price'
  | 'value'
  | 'shipmentDate'
  | 'orderDate'
  | 'colorSize'
  | 'bom'
  | 'smv'
  | 'fob'
  | 'cm'
  | 'profit'
  | 'efficiency'
  | 'target'
  | 'output'
  | 'reject'
  | 'ot'
  | 'late'
  | 'reason'
  | 'supplier'
  | 'approval'
  | 'all';

export type QueryOperation = 'count' | 'sum' | 'max' | 'min' | 'avg' | 'list' | 'detail';

export type TimeFilter =
  | { kind: 'today' }
  | { kind: 'yesterday' }
  | { kind: 'this_week' }
  | { kind: 'this_month' }
  | { kind: 'last_month' }
  | { kind: 'upcoming' }
  | { kind: 'overdue' }
  | { kind: 'month'; monthIndex: number; year?: number };

export interface NumericFilter {
  op: 'gt' | 'lt' | 'gte' | 'lte' | 'eq';
  value: number;
}

export interface DomainScore {
  domain: ErpDomain;
  score: number;
  matchedBy: string[];
}

export interface ParsedQuery {
  raw: string;
  normalized: string;
  tokens: string[];
  domains: DomainScore[];
  fields: Set<ErpField>;
  operation: QueryOperation;
  statusFilter: string | null;
  timeFilter: TimeFilter | null;
  departmentFilter: string | null;
  categoryFilter: string | null;
  numericFilter: NumericFilter | null;
  isFollowUp: boolean;
  hasFollowUpPronoun: boolean;
  isGreeting: boolean;
  wantAll: boolean;
  missingFilter: boolean;
}

// Bengali Unicode -> Banglish/English canonical phrases
const BENGALI_UNICODE_MAP: Array<[RegExp, string]> = [
  [/বায়ারদের|বায়ারের|বায়ার|বাইয়ার|বেয়ার|ভায়ার|আয়ার|আয়ের|মায়ার|তায়ার|ক্রেতা|ক্লায়েন্ট|গ্রাহক/g, ' buyer '],
  [/সাপ্লায়ারদের|সাপ্লায়ার|সাপ্লাইয়ার|সরবরাহকারী|ভেন্ডর/g, ' supplier '],
  [/এজেন্ট/g, ' agent '],
  [/অর্ডারগুলো|অর্ডারগুলা|অর্ডারের|অর্ডার|অডার|আদার/g, ' order '],
  [/বিক্রি|বিক্রয়|সেল|আয়|টার্নওভার/g, ' sale '],
  [/টাকা|টাকার/g, ' taka '],
  [/ডলার/g, ' dollar '],
  [/ইমেইল|ই-মেইল|জিমেইল|মেইল/g, ' email '],
  [/মেসেজ|ম্যাসেজ|বার্তা|রিপ্লাই/g, ' message '],
  [/ফোন|মোবাইল|নাম্বার|নম্বর/g, ' phone '],
  [/যোগাযোগ|কন্টাক্ট/g, ' contact '],
  [/দেশ|দেশের/g, ' country '],
  [/কর্মচারীদের|কর্মচারী|কর্মী|এমপ্লয়ি|স্টাফ|লোকজন|লোক|মানুষ/g, ' employee '],
  [/বেতন|স্যালারি|সেলারি|মজুরি/g, ' salary '],
  [/ছুটি|ছুটির/g, ' leave '],
  [/হাজিরা|উপস্থিতি|অ্যাটেনডেন্স/g, ' attendance '],
  [/অনুপস্থিত/g, ' absent '],
  [/উপস্থিত/g, ' present '],
  [/দেরি|লেট/g, ' late '],
  [/ওভারটাইম/g, ' overtime '],
  [/প্রোডাকশন|উৎপাদন/g, ' production '],
  [/কাটিং|কাটা/g, ' cutting '],
  [/সুইং|সেলাই/g, ' sewing '],
  [/ফিনিশিং|প্যাকিং/g, ' finishing '],
  [/রিজেক্ট|রিজেকশন|নষ্ট|ডিফেক্ট/g, ' rejection '],
  [/লাইন/g, ' line '],
  [/ফ্লোর/g, ' floor '],
  [/স্টাইল/g, ' style '],
  [/কাপড়|ফ্যাব্রিক/g, ' fabric '],
  [/সুতা|ইয়ার্ন/g, ' yarn '],
  [/শিপমেন্ট|ডেলিভারি/g, ' shipment '],
  [/পাঠাও|পাঠান|সেন্ড/g, ' send '],
  [/কস্টিং|খরচ/g, ' costing '],
  [/লাভ|মুনাফা|প্রফিট/g, ' profit '],
  [/ম্যানপাওয়ার|জনবল/g, ' manpower '],
  [/অ্যাপ্রুভাল|অনুমোদন|অ্যাপ্রুভ|এপ্রুভ/g, ' approval '],
  [/অ্যাড|এড|যোগ|যুক্ত|তৈরি|বানাও|বানান|বানাবো|নতুন/g, ' add '],
  [/এন্ট্রি|এন্ট্রি\s*কর/g, ' entry '],
  [/ডামি|সামি|দামি|স্যাম্পল|টেস্ট|ডেমো|নমুনা|যেকোনো|যে কোনো/g, ' dummy '],
  [/ডাটা|ডেটা/g, ' data '],
  [/করো|করেন|করুন|করে|করবো|করতে|করি/g, ' koro '],
  [/খোলো|খুলুন|ওপেন|নিয়ে\s*যাও|যাও/g, ' navigate '],
  [/সিজন/g, ' season '],
  [/ব্র্যান্ড/g, ' brand '],
  [/রঙ|কালার/g, ' color '],
  [/সাইজ/g, ' size '],
  [/অ্যাকাউন্টিং|অ্যাকাউন্টস|হিসাব/g, ' accounting '],
  [/ভাউচার/g, ' voucher '],
  [/কয়টা|কতগুলো|কতগুলা|কতজন|কতটা|কত/g, ' koyta '],
  [/তাদের|ওদের|তার|ওর|এগুলোর|সেগুলোর|ওইগুলোর/g, ' tader '],
  [/সবগুলো|সবগুলা|সব|সকল|মোট/g, ' all total '],
  [/নামগুলো|নামগুলা|নাম/g, ' name '],
  [/তালিকা|লিস্ট/g, ' list '],
  [/গুলো|গুলা/g, ' '],
  [/আজকে|আজকের|আজ/g, ' today '],
  [/গতকাল|কালকের/g, ' yesterday '],
  [/বাকি|পেন্ডিং|অপেক্ষমাণ/g, ' pending '],
  [/সর্বোচ্চ|সবচেয়ে বেশি|বেশি/g, ' highest '],
  [/সর্বনিম্ন|সবচেয়ে কম|কম/g, ' lowest '],
  [/দাও|দিন|দেখাও|দেখান|দেখো|বলো|বলেন|জানাও|চাই|আছে|কিনা/g, ' show '],
  [/বুঝেন|বোঝেন|বুঝো|বোঝো|বুজো|শুনেন|শোনো/g, ' bujhen '],
  [/আমার|আমাদের/g, ' amar '],
  [/ভাই|আরে|একটু|কথা/g, ' kotha '],
  [/হ্যালো|হাই|সালাম|আসসালামু আলাইকুম/g, ' salam '],
];

const BN_CONSONANTS: Record<string, string> = {
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng',
  'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
  'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
  'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh',
  'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y',
  'ৎ': 't', 'ং': 'ng', 'ঃ': 'h', 'ঁ': '',
};

const BN_VOWELS: Record<string, string> = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u',
  'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
};

const BN_SIGNS: Record<string, string> = {
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u',
  'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou',
  '্': '', '্য': 'y', '্র': 'r',
};

const BN_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

function transliterateRemainingBengali(input: string): string {
  const chars = Array.from(input);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (BN_DIGITS[ch] !== undefined) {
      out += BN_DIGITS[ch];
    } else if (BN_VOWELS[ch] !== undefined) {
      out += BN_VOWELS[ch];
    } else if (BN_SIGNS[ch] !== undefined) {
      out += BN_SIGNS[ch];
    } else if (BN_CONSONANTS[ch] !== undefined) {
      out += BN_CONSONANTS[ch];
      const next = chars[i + 1];
      const nextIsSign = next && BN_SIGNS[next] !== undefined;
      const nextIsConsonant = next && BN_CONSONANTS[next] !== undefined;
      if (!nextIsSign && next !== '্' && nextIsConsonant) {
        out += 'o';
      }
    } else if (/[\u0980-\u09FF]/.test(ch)) {
      out += '';
    } else {
      out += ch;
    }
  }
  return out;
}

// Banglish / typo / synonym canonicalization
const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(e-?mail|g-?mail|gmails|gamil|gmaill|gmal|emil|emial|imail|mail\s*id|email\s*id|mail\s*address|emails|mails)\b/g, 'email'],
  [/\b(phn|fon|fone|mbl|mob|nmbr|numbr|nombor|nambar|cell\s*no|phone\s*no|mobile\s*no|contact\s*no|telephone|tel|whatsapp|phones|numbers)\b/g, 'phone'],
  [/\b(buyar|byer|bayer|bayers|byers|buyers|buyerder|buyer-der|buyerer|buyer-er|buyergulo|buyergula|buyer-gulo|baiyar|bayar|beyar|bhayar|ayar|ayer|kroykari|kreta)\b/g, 'buyer'],
  [/\b(dummy|sami|dami|sample|demo|test\s*data|fake|random|jekono)\b/g, 'dummy'],
  [/\b(massage|messege|msg|messages|massages|riply|replies)\b/g, 'message'],
  [/\b(client|clients|customer|customers|clientder|customerder)\b/g, 'buyer'],
  [/\b(supplyer|supplyers|suplier|supliers|saplayer|saplayers|suplyer|supliyer|suppliers|supplierder|supplier-der|suppliergula|suppliergulo|vendor|vendors|vendorder|sorborahokari|bepari)\b/g, 'supplier'],
  [/\b(ordar|ordars|oders|orderer|order-er|orderder|ordergulo|ordergula|order-gulo|orders)\b/g, 'order'],
  [/\b(purchase\s*orders?|po-?gulo|po-?gula|po-?er|pos)\b/g, 'po'],
  [/\b(work\s*orders?|workorder|workorders|wos)\b/g, 'workorder'],
  [/\b(salari|selary|selari|salry|beton|mashik|maheena|wages)\b/g, 'salary'],
  [/\b(attendence|atendens|atendance|atendance|hazira|hajira)\b/g, 'attendance'],
  [/\b(onuposthit|aseni|asheni|absentee|absents)\b/g, 'absent'],
  [/\b(uposthit|presents)\b/g, 'present'],
  [/\b(deri|derite|lates)\b/g, 'late'],
  [/\b(styel|styl|styles|styleer|stylegulo|stylegula)\b/g, 'style'],
  [/\b(lok\s*lagbe|manpower\s*lagbe|short\s*ase|vacancy|vacancies|shortfall)\b/g, 'manpower'],
  [/\b(employe|employes|emploee|employees|employeeder|employee-der|employeder|staffs|workers|workerder|operators|kormi|kormochari|lokjon|lok|loker|lokder|manush)\b/g, 'employee'],
  [/\b(chhuti|chuti|chutir|leaves)\b/g, 'leave'],
  [/\b(koyta|koita|kotota|kotogula|kotoghula|kotogulo|koto\s*gula|koto\s*ghula|koto\s*gulo|koto\s*jon|kojon|kotojon|koyjon|how\s*many)\b/g, 'koyta'],
  [/\b(kototaka|koto\s*taka|koto\s*takar|kototakar|koto\s*dollar|kotodollar|koto\s*usd|takar)\b/g, 'koto_money'],
  [/\b(ghula|gula|gulo|gulor|gular|gulu)\b/g, ''],
  [/\b(tader|taderke|taderer|oder|oderke|oderer|oigular|oigulo|oigula|egular|egulo|egula|segular|segulo|segula|their|them|those|these)\b/g, 'tader'],
  [/\b(ajke|aajke|ajker|aajker|ajk|aaj)\b/g, 'today'],
  [/\b(gotokal|gotokaler|yesterday)\b/g, 'yesterday'],
  [/\b(shob|sob|shobai|sobai|shobgulo|sobgulo|shobkisu|sobkisu)\b/g, 'all'],
  [/\b(nam|naam|names)\b/g, 'name'],
  [/\b(talika|lists)\b/g, 'list'],
  [/\b(dekhaw|dekhao|dekhan|dekhay|bolo|bolen|janao|janaw|dao|din|den|chai|lagbe|dorkar)\b/g, 'show'],
  [/\b(korun|koren|korbo|korte|kori|korche|korse)\b/g, 'koro'],
  [/\b(ache|ase|achen|asen|thake|thakle)\b/g, 'ase'],
  [/\b(bikri|bikroy|sell|sales|turnover|revenue|earning|income)\b/g, 'sale'],
  [/\b(pathano|delivery|dispatch|export|shipments|shipping)\b/g, 'shipment'],
  [/\b(kapor|kaporer|fabrics)\b/g, 'fabric'],
  [/\b(suta|yarns)\b/g, 'yarn'],
  [/\b(katakati|cut)\b/g, 'cutting'],
  [/\b(selai)\b/g, 'sewing'],
  [/\b(effi|efficiencies)\b/g, 'efficiency'],
  [/\b(packed|pack|iron|poly)\b/g, 'finishing'],
  [/\b(reject|rejects|rejection|rejections|defect|defects|bhanga|nosto|kharab|kharap)\b/g, 'rejection'],
  [/\b(lav|munafa|profits|margin)\b/g, 'profit'],
  [/\b(khoroch|pre-?costing)\b/g, 'costing'],
  [/\b(desh|countries|nation)\b/g, 'country'],
  [/\b(sabcheye\s*beshi|sobcheye\s*beshi|shobcheye\s*beshi|highest|maximum|largest|biggest|most|top|best)\b/g, 'highest'],
  [/\b(sabcheye\s*kom|sobcheye\s*kom|shobcheye\s*kom|lowest|minimum|smallest|cheapest|earliest|least)\b/g, 'lowest'],
  [/\b(gor|average|avg)\b/g, 'average'],
  [/\b(lines)\b/g, 'line'],
  [/\b(floors)\b/g, 'floor'],
  [/\b(brands)\b/g, 'brand'],
  [/\b(agents)\b/g, 'agent'],
  [/\b(seasons)\b/g, 'season'],
  [/\b(colors|colours|colour)\b/g, 'color'],
  [/\b(sizes)\b/g, 'size'],
  [/\b(parts|panels|panel)\b/g, 'part'],
  [/\b(roles)\b/g, 'role'],
  [/\b(departments|dept)\b/g, 'department'],
  [/\b(designations|post|posts|podobi)\b/g, 'designation'],
  [/\b(requisitions|mpreq)\b/g, 'requisition'],
  [/\b(budgets)\b/g, 'budget'],
  [/\b(approvals|approve|approver|approvers)\b/g, 'approval'],
  [/\b(contacts|representative|person)\b/g, 'contact'],
  [/\b(details|detail|bistarito|info|information)\b/g, 'details'],
  [/\b(hisab|obostha|report|reports|summary|overview|status)\b/g, 'summary'],
];

const SUFFIX_ROOTS = [
  'buyer', 'supplier', 'employee', 'order', 'style', 'workorder', 'salary',
  'leave', 'attendance', 'shipment', 'fabric', 'yarn', 'line', 'floor',
  'brand', 'agent', 'season', 'color', 'size', 'department', 'approval',
  'manpower', 'requisition', 'budget', 'rejection', 'production', 'cutting',
  'sewing', 'finishing', 'costing', 'profit', 'email', 'phone', 'contact', 'country',
];

const CANONICAL_VOCAB = [
  'buyer', 'brand', 'agent', 'supplier', 'workorder', 'procurement', 'order',
  'shipment', 'style', 'fabric', 'yarn', 'consumption', 'wastage', 'composition',
  'dyeing', 'costing', 'profit', 'production', 'cutting', 'sewing', 'finishing',
  'rejection', 'efficiency', 'line', 'floor', 'employee', 'salary', 'attendance',
  'absent', 'present', 'late', 'overtime', 'leave', 'manpower', 'budget',
  'requisition', 'approval', 'season', 'garment', 'combine', 'email', 'phone',
  'contact', 'country', 'incoterms', 'bank', 'card', 'blood', 'gender', 'color',
  'size', 'breakdown', 'summary', 'overview', 'dashboard', 'yesterday', 'today',
  'pending', 'approved', 'rejected', 'confirmed', 'active', 'inactive', 'highest',
  'lowest', 'average', 'department', 'designation', 'section', 'details', 'sale',
  'product', 'serial', 'limit', 'excess', 'target', 'output', 'hourly',
];

const STOPWORDS = new Set([
  'ami', 'amader', 'amar', 'apni', 'apnar', 'tumi', 'tomar', 'kore', 'kora',
  'hoise', 'hoyeche', 'hoilo', 'hobe', 'hocche', 'chilo', 'silo', 'thake',
  'theke', 'teke', 'diye', 'niye', 'jante', 'chachi', 'chai', 'bolsi', 'bolse',
  'bujhi', 'parbe', 'pare', 'pase', 'pasei', 'sathe', 'eksathe', 'akshathe',
  'moddhe', 'vitore', 'kache', 'jonno', 'jonyo', 'ar', 'ebong', 'and', 'with',
  'the', 'for', 'from', 'that', 'this', 'what', 'which', 'where', 'when', 'whom',
  'whose', 'have', 'has', 'had', 'are', 'was', 'were', 'been', 'will', 'would',
  'could', 'should', 'can', 'please', 'give', 'show', 'tell', 'know', 'want',
  'need', 'some', 'many', 'much', 'more', 'most', 'only', 'just', 'also', 'here',
  'there', 'about', 'into', 'than', 'then', 'ekta', 'akta', 'ekhon', 'akhon',
  'kono', 'jekono', 'naki', 'kina', 'kintu', 'tobe', 'abar', 'baki', 'simple',
  'exact', 'live', 'data', 'record', 'records', 'database', 'system',
]);

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return 99;
  const dp: number[] = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lb; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[lb];
}

function fuzzyCorrectToken(token: string): string {
  if (token.length < 4) return token;
  if (/^\d/.test(token) || token.includes('@') || token.includes('-')) return token;
  if (STOPWORDS.has(token) || CANONICAL_VOCAB.includes(token)) return token;

  // Strip Banglish suffix attached directly to known root (e.g. buyerder, suppliergulo)
  for (const root of SUFFIX_ROOTS) {
    if (token.startsWith(root) && token.length <= root.length + 4) {
      const rest = token.slice(root.length);
      if (/^(s|es|er|der|ke|te|ta|ti|gulo|gula|ghula|r)?$/.test(rest)) {
        return root;
      }
    }
  }

  const maxDist = token.length >= 7 ? 2 : 1;
  let bestWord = token;
  let bestDist = maxDist + 1;
  for (const vocab of CANONICAL_VOCAB) {
    if (Math.abs(vocab.length - token.length) > maxDist) continue;
    const d = levenshtein(token, vocab);
    if (d < bestDist) {
      bestDist = d;
      bestWord = vocab;
      if (d === 1 && maxDist === 1) break;
    }
  }
  return bestWord;
}

export function normalizeQueryText(rawText: string): string {
  // 0. Normalize Unicode NFC & collapse decomposed Bengali nukta letters
  let s = rawText
    .trim()
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, 'য়')
    .replace(/\u09A1\u09BC/g, 'ড়')
    .replace(/\u09A2\u09BC/g, 'ঢ়');

  // 1. Map known Bengali Unicode words/phrases
  for (const [pattern, replacement] of BENGALI_UNICODE_MAP) {
    s = s.replace(pattern, replacement);
  }
  // 1b. Phonetic-transliterate any remaining Bengali Unicode words (so nothing is silently dropped!)
  s = transliterateRemainingBengali(s);

  // 2. Lowercase and keep ASCII word chars, @, ., -
  s = s.toLowerCase().replace(/[^a-z0-9@\s._-]/g, ' ').replace(/\s+/g, ' ').trim();

  // 3. Apply phrase & Banglish canonical replacements
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    s = s.replace(pattern, replacement);
  }
  s = s.replace(/\s+/g, ' ').trim();

  // 4. Token-level suffix stripping & Levenshtein fuzzy correction
  const tokens = s.split(' ').filter(Boolean).map(fuzzyCorrectToken);
  return tokens.join(' ');
}

function hasWord(text: string, words: string[]): boolean {
  return words.some((w) => {
    if (w.includes(' ')) return text.includes(w);
    const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
  });
}

function parseTimeFilter(q: string): TimeFilter | null {
  if (hasWord(q, ['today'])) return { kind: 'today' };
  if (hasWord(q, ['yesterday'])) return { kind: 'yesterday' };
  if (hasWord(q, ['this week', 'ei soptaho', 'ei week'])) return { kind: 'this_week' };
  if (hasWord(q, ['this month', 'ei mash', 'ei mase', 'current month', 'chalti mash'])) return { kind: 'this_month' };
  if (hasWord(q, ['last month', 'goto mash', 'agermash', 'previous month'])) return { kind: 'last_month' };
  if (hasWord(q, ['upcoming', 'samner', 'samne', 'next', 'ashche', 'ashte'])) return { kind: 'upcoming' };
  if (hasWord(q, ['overdue', 'delay', 'delayed', 'expired', 'par hoye geche'])) return { kind: 'overdue' };

  const months: Array<[string[], number]> = [
    [['january', 'jan'], 0],
    [['february', 'feb'], 1],
    [['march', 'mar'], 2],
    [['april', 'apr'], 3],
    [['may'], 4],
    [['june', 'jun'], 5],
    [['july', 'jul'], 6],
    [['august', 'aug'], 7],
    [['september', 'sep', 'sept'], 8],
    [['october', 'oct'], 9],
    [['november', 'nov'], 10],
    [['december', 'dec'], 11],
  ];
  for (const [names, monthIndex] of months) {
    if (hasWord(q, names)) {
      const yearMatch = q.match(/\b(20\d{2})\b/);
      return { kind: 'month', monthIndex, year: yearMatch ? Number(yearMatch[1]) : undefined };
    }
  }
  return null;
}

function parseNumericToken(rawNum: string, hasK: boolean): number {
  const num = Number(rawNum.replace(/,/g, ''));
  if (Number.isNaN(num)) return NaN;
  return hasK ? num * 1000 : num;
}

function parseNumericFilter(raw: string): NumericFilter | null {
  const s = raw.toLowerCase();
  const symMatch = s.match(/(>=|<=|>|<|=)\s*([0-9,]+(?:\.[0-9]+)?)(k)?/);
  if (symMatch) {
    const val = parseNumericToken(symMatch[2], Boolean(symMatch[3]));
    const opMap: Record<string, NumericFilter['op']> = {
      '>': 'gt',
      '<': 'lt',
      '>=': 'gte',
      '<=': 'lte',
      '=': 'eq',
    };
    if (!Number.isNaN(val)) return { op: opMap[symMatch[1]], value: val };
  }

  const banglishAbove = s.match(/([0-9,]+)(k)?\s*(?:er\s*)?(?:beshi|upore|above|over|more\s*than|greater\s*than|plus|\+)/);
  if (banglishAbove) {
    const val = parseNumericToken(banglishAbove[1], Boolean(banglishAbove[2]));
    if (!Number.isNaN(val)) return { op: 'gt', value: val };
  }
  const engAbove = s.match(/(?:above|over|more\s*than|greater\s*than|at\s*least|minimum)\s*([0-9,]+)(k)?/);
  if (engAbove) {
    const val = parseNumericToken(engAbove[1], Boolean(engAbove[2]));
    if (!Number.isNaN(val)) return { op: 'gte', value: val };
  }

  const banglishBelow = s.match(/([0-9,]+)(k)?\s*(?:er\s*)?(?:kom|niche|below|under|less\s*than)/);
  if (banglishBelow) {
    const val = parseNumericToken(banglishBelow[1], Boolean(banglishBelow[2]));
    if (!Number.isNaN(val)) return { op: 'lt', value: val };
  }
  const engBelow = s.match(/(?:below|under|less\s*than|at\s*most|maximum)\s*([0-9,]+)(k)?/);
  if (engBelow) {
    const val = parseNumericToken(engBelow[1], Boolean(engBelow[2]));
    if (!Number.isNaN(val)) return { op: 'lte', value: val };
  }
  return null;
}

export function parseErpQuery(rawQuery: string): ParsedQuery {
  const normalized = normalizeQueryText(rawQuery);
  const tokens = normalized.split(' ').filter(Boolean);

  // Extract requested fields
  const fields = new Set<ErpField>();
  if (hasWord(normalized, ['email'])) fields.add('email');
  if (hasWord(normalized, ['phone'])) fields.add('phone');
  if (hasWord(normalized, ['contact'])) fields.add('contact');
  if (hasWord(normalized, ['country'])) fields.add('country');
  if (hasWord(normalized, ['incoterm', 'incoterms', 'term', 'terms'])) fields.add('incoterms');
  if (hasWord(normalized, ['name', 'ke ke', 'kon kon', 'kara'])) fields.add('name');
  if (hasWord(normalized, ['code'])) fields.add('code');
  if (hasWord(normalized, ['status'])) fields.add('status');
  if (hasWord(normalized, ['salary'])) fields.add('salary');
  if (hasWord(normalized, ['bank', 'account', 'bkash', 'paymode', 'pay mode'])) fields.add('bank');
  if (hasWord(normalized, ['card', 'proximity', 'joining', 'join'])) fields.add('card');
  if (hasWord(normalized, ['blood'])) fields.add('bloodGroup');
  if (hasWord(normalized, ['gender', 'male', 'female'])) fields.add('gender');
  if (hasWord(normalized, ['nid'])) fields.add('nid');
  if (hasWord(normalized, ['department'])) fields.add('department');
  if (hasWord(normalized, ['designation'])) fields.add('designation');
  if (hasWord(normalized, ['section'])) fields.add('section');
  if (hasWord(normalized, ['qty', 'quantity', 'pcs', 'piece', 'poriman', 'volume'])) fields.add('qty');
  if (hasWord(normalized, ['price', 'rate', 'unit price'])) fields.add('price');
  if (hasWord(normalized, ['koto_money', 'taka', 'dollar', 'usd', 'value', 'amount'])) fields.add('value');
  if (hasWord(normalized, ['shipment'])) fields.add('shipmentDate');
  if (hasWord(normalized, ['color', 'size', 'breakdown', 'sku'])) fields.add('colorSize');
  if (hasWord(normalized, ['bom', 'fabric', 'gsm', 'yarn', 'consumption', 'wastage', 'composition', 'dyeing'])) fields.add('bom');
  if (hasWord(normalized, ['smv'])) fields.add('smv');
  if (hasWord(normalized, ['fob'])) fields.add('fob');
  if (hasWord(normalized, ['cm'])) fields.add('cm');
  if (hasWord(normalized, ['profit'])) fields.add('profit');
  if (hasWord(normalized, ['efficiency'])) fields.add('efficiency');
  if (hasWord(normalized, ['target'])) fields.add('target');
  if (hasWord(normalized, ['output'])) fields.add('output');
  if (hasWord(normalized, ['rejection'])) fields.add('reject');
  if (hasWord(normalized, ['overtime', 'ot'])) fields.add('ot');
  if (hasWord(normalized, ['late'])) fields.add('late');
  if (hasWord(normalized, ['reason'])) fields.add('reason');
  if (hasWord(normalized, ['supplier'])) fields.add('supplier');
  if (hasWord(normalized, ['approval'])) fields.add('approval');
  if (hasWord(normalized, ['details'])) fields.add('all');

  // Operation detection
  let operation: QueryOperation = 'list';
  if (hasWord(normalized, ['highest'])) operation = 'max';
  else if (hasWord(normalized, ['lowest'])) operation = 'min';
  else if (hasWord(normalized, ['average'])) operation = 'avg';
  else if (hasWord(normalized, ['koyta', 'count', 'number of'])) operation = 'count';
  else if (hasWord(normalized, ['total', 'sum', 'mot'])) operation = 'sum';
  else if (fields.has('all')) operation = 'detail';

  // Status filter
  let statusFilter: string | null = null;
  if (hasWord(normalized, ['pending', 'baki', 'unapproved', 'waiting'])) statusFilter = 'Pending';
  else if (hasWord(normalized, ['approved'])) statusFilter = 'Approved';
  else if (hasWord(normalized, ['rejected'])) statusFilter = 'Rejected';
  else if (hasWord(normalized, ['confirmed'])) statusFilter = 'Confirmed';
  else if (hasWord(normalized, ['inactive', 'lefty', 'closed'])) statusFilter = 'Inactive';
  else if (hasWord(normalized, ['active'])) statusFilter = 'Active';
  else if (hasWord(normalized, ['absent'])) statusFilter = 'Absent';
  else if (hasWord(normalized, ['late'])) statusFilter = 'Late';
  else if (hasWord(normalized, ['present'])) statusFilter = 'Present';

  // Department & Category filters
  let departmentFilter: string | null = null;
  if (hasWord(normalized, ['sewing'])) departmentFilter = 'Sewing';
  else if (hasWord(normalized, ['finishing'])) departmentFilter = 'Finishing';
  else if (hasWord(normalized, ['cutting'])) departmentFilter = 'Cutting';
  else if (hasWord(normalized, ['merchandising', 'merchandiser'])) departmentFilter = 'Merchandising';

  let categoryFilter: string | null = null;
  if (hasWord(normalized, ['staff'])) categoryFilter = 'Staff';
  else if (hasWord(normalized, ['operator'])) categoryFilter = 'Operator';
  else if (hasWord(normalized, ['worker'])) categoryFilter = 'Worker';

  const timeFilter = parseTimeFilter(normalized);
  const numericFilter = parseNumericFilter(rawQuery);
  const wantAll = hasWord(normalized, ['all', 'list']);
  const missingFilter = hasWord(normalized, ['nei', 'nai', 'missing', 'without', 'empty', 'blank', 'chhara', 'set kora nei']);

  // Follow-up & greeting
  const hasFollowUpPronoun = hasWord(normalized, ['tader', 'aro', 'more', 'details', 'ar ki']);
  const isGreeting = hasWord(normalized, ['hi', 'hello', 'hey', 'salam', 'hlw', 'kemon acho', 'good morning', 'good afternoon', 'good evening']);

  // Weighted Domain Scoring
  const scores = new Map<ErpDomain, { score: number; matchedBy: string[] }>();
  const addScore = (domain: ErpDomain, pts: number, reason: string) => {
    const cur = scores.get(domain) || { score: 0, matchedBy: [] };
    cur.score += pts;
    cur.matchedBy.push(reason);
    scores.set(domain, cur);
  };

  if (hasWord(normalized, ['buyer'])) addScore('buyers', 10, 'buyer');
  if (hasWord(normalized, ['mal kara kine', 'ke mal kine', 'bideshi'])) addScore('buyers', 9, 'indirect-buyer');
  if (hasWord(normalized, ['brand'])) addScore('buyerBrands', 11, 'brand');
  if (hasWord(normalized, ['agent', 'buying house', 'liaison'])) addScore('buyingAgents', 11, 'agent');

  if (hasWord(normalized, ['supplier'])) addScore('suppliers', 12, 'supplier');
  if (hasWord(normalized, ['kar kach theke', 'kapor kini', 'accessories kini'])) addScore('suppliers', 10, 'indirect-supplier');
  if (hasWord(normalized, ['workorder', 'wo', 'procurement'])) addScore('workOrders', 11, 'workorder');

  if (hasWord(normalized, ['sale', 'koto_money', 'fob value', 'total value'])) addScore('sales', 10, 'sale');
  if (hasWord(normalized, ['shipment'])) addScore('shipments', 11, 'shipment');
  if (hasWord(normalized, ['order', 'po', 'batch', 'job'])) addScore('purchaseOrders', 9, 'order');
  if (hasWord(normalized, ['combine', 'job combine', 'combine po'])) addScore('jobCombine', 12, 'combine');
  if (hasWord(normalized, ['color', 'size', 'breakdown', 'sku'])) addScore('poBreakdowns', 10, 'breakdown');

  if (hasWord(normalized, ['costing', 'profit', 'cm'])) addScore('costing', 11, 'costing');
  if (hasWord(normalized, ['bom', 'fabric', 'gsm', 'yarn', 'consumption', 'wastage', 'composition', 'dyeing'])) addScore('fabricBom', 11, 'bom');
  if (hasWord(normalized, ['set breakdown', 'component style'])) addScore('setBreakdowns', 12, 'set-breakdown');
  if (hasWord(normalized, ['style', 'smv'])) addScore('styles', 9, 'style');

  if (hasWord(normalized, ['excess cut', 'short ship', 'cutting limit'])) addScore('cuttingLimit', 12, 'cutting-limit');
  if (hasWord(normalized, ['rejection'])) addScore('rejections', 12, 'rejection');
  if (hasWord(normalized, ['finishing'])) addScore('finishing', 10, 'finishing');
  if (hasWord(normalized, ['sewing', 'efficiency'])) addScore('sewing', 10, 'sewing');
  if (hasWord(normalized, ['cutting'])) addScore('cutting', 10, 'cutting');
  if (hasWord(normalized, ['line', 'floor'])) addScore('productionLines', 9, 'line-floor');
  if (hasWord(normalized, ['production', 'hourly', 'target', 'output', 'wip', 'pipeline'])) addScore('production', 9, 'production');

  if (hasWord(normalized, ['leave'])) addScore('leave', 12, 'leave');
  if (hasWord(normalized, ['attendance', 'absent', 'present', 'late', 'overtime', 'timecard', 'shift'])) addScore('attendance', 11, 'attendance');
  if (hasWord(normalized, ['salary', 'bank', 'bkash', 'paymode'])) addScore('salary', 10, 'salary');
  if (hasWord(normalized, ['employee', 'designation', 'blood', 'nid', 'proximity', 'card', 'roster'])) addScore('employees', 11, 'employee');
  if (hasWord(normalized, ['department', 'kaj kore', 'ke ke', 'kader']) && !hasWord(normalized, ['target', 'efficiency', 'output', 'hourly', 'line'])) {
    addScore('employees', 12, 'people-department');
  }

  if (hasWord(normalized, ['requisition'])) addScore('manpowerRequisition', 12, 'requisition');
  if (hasWord(normalized, ['manpower', 'budget', 'shortfall', 'vacancy', 'hiring', 'recruitment', 'lok lagbe', 'short ase'])) addScore('manpowerBudget', 11, 'manpower');

  if (hasWord(normalized, ['approval group', 'workflow', 'hierarchy', 'ke approval', 'kara approval', 'kar kache'])) addScore('approvalGroups', 14, 'approval-group');
  else if (hasWord(normalized, ['approval']) && !hasWord(normalized, ['leave', 'requisition'])) addScore('approvalGroups', 12, 'approval');
  if (hasWord(normalized, ['garment part', 'part', 'rib', 'collar', 'cuff', 'neck'])) addScore('garmentParts', 10, 'garment-part');
  if (hasWord(normalized, ['season'])) addScore('seasons', 11, 'season');
  if (hasWord(normalized, ['product type', 'item banai', 'ki ki banai', 'category'])) addScore('productTypes', 10, 'product-type');
  if (hasWord(normalized, ['serial format', 'job serial'])) addScore('jobSerialFormat', 12, 'serial-format');
  if (hasWord(normalized, ['voucher', 'vouchers', 'expense', 'ledger', 'journal'])) addScore('vouchers', 12, 'voucher');
  if (hasWord(normalized, ['lc', 'l/c', 'receivable', 'commercial invoice', 'realization'])) addScore('exportLc', 12, 'export-lc');
  if (hasWord(normalized, ['accounting', 'accounts', 'finance', 'chart of accounts', 'trial balance', 'cash', 'profit loss'])) addScore('accounting', 11, 'accounting');
  if (hasWord(normalized, ['salary sheet', 'payslip', 'payslips', 'payroll run', 'disburse', 'hajira bonus'])) addScore('salarySheet', 13, 'salary-sheet');
  if (hasWord(normalized, ['overview', 'dashboard', 'summary', 'ki ki ase', 'full report', 'help'])) addScore('overview', 8, 'overview');

  const domains: DomainScore[] = Array.from(scores.entries())
    .map(([domain, info]) => ({ domain, score: info.score, matchedBy: info.matchedBy }))
    .sort((a, b) => b.score - a.score);

  const isFollowUp = hasFollowUpPronoun || (domains.length === 0 && fields.size > 0);

  return {
    raw: rawQuery,
    normalized,
    tokens,
    domains,
    fields,
    operation,
    statusFilter,
    timeFilter,
    departmentFilter,
    categoryFilter,
    numericFilter,
    isFollowUp,
    hasFollowUpPronoun,
    isGreeting,
    wantAll,
    missingFilter,
  };
}

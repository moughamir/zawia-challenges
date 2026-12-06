import { QUESTIONS } from './data'
import type { Locale } from './lib/locale'

/* Counts the copy quotes are read from the real data, so the page cannot overstate it. */
const QUESTION_COUNT = QUESTIONS.length
const SKILL_COUNT = new Set(QUESTIONS.map((q) => q.skill)).size

/*
  Every string on the site lives here: brand, navigation, landing sections,
  plans, FAQ and form copy. Seed data (challenges, questions, sample reports) is in
  data.ts. Every image goes through IMAGES so you can swap in your own files
  in public/images/ from one place.
*/

export let BRAND = {
  name: "ZAW'IA",
  tagline: 'Coding challenges for the AI builders of Morocco',
  email: 'hello@zawia.tech',
}

export let IMAGES = {
  hero: { src: '/images/hero.webp', alt: 'A figure conducting arcs of green light over rows of developers at laptops' },
  community: { src: '/images/community.webp', alt: 'Developers working together at a long table late at night' },
  arcs: { src: '/images/arcs.webp', alt: '' },
}

export type NavItem = { label: string; href: string; description?: string }

export let PRODUCT_MENU: NavItem[] = [
  { label: 'Live challenge', href: '/demo', description: 'Try the builder experience: editor, tests and assistant' },
  { label: 'Question library', href: '/library', description: `${QUESTION_COUNT} vetted questions across ${SKILL_COUNT} skills` },
  { label: 'Challenge builder', href: '/assessments', description: 'Pick questions, set a time limit, invite builders' },
  { label: 'Challenge reports', href: '/reports', description: 'Scores, code playback and AI usage in one view' },
]

export let NAV: NavItem[] = [
  { label: 'Solutions', href: '/#solutions' },
  { label: 'Resources', href: '/developers' },
  { label: 'Pricing', href: '/pricing' },
]

export let NAV_ACTIONS = {
  developers: { label: 'For developers', href: '/developers' },
  demo: { label: 'Request demo', href: '/request-demo' },
  signup: { label: 'Sign up', href: '/signup' },
}

export let HERO = {
  lineOne: 'Challenges for how builders build',
  lead: 'with',
  human: 'human',
  ai: 'AI',
  sub: 'Run real coding challenges, see how builders work alongside AI, and grow on evidence instead of résumés.',
  cta: { label: 'Try a sample challenge', href: '/demo' },
}

export let LOGOS = ['Ai4X Academy', "ZAW'IA", 'Tardigrade', 'Kezakoo', 'Qafila', 'Twiza', '7rayfi', 'Morchid']

export let LOGO_CAPTION = "7rayfi across Morocco build, share and grow with ZAW'IA"

export let SOLUTIONS = {
  eyebrow: 'One platform, every stage',
  title: 'From first challenge to final build',
  sub: "Three tools share one question bank, one rubric and one report, so every review starts from the same evidence.",
  tabs: [
    {
      id: 'screen',
      label: 'Challenge',
      title: 'Async challenges that feel like real work',
      body: 'Builders solve in a full editor with tests they can run and an assistant they may use. You get the code, the runs and every prompt.',
      points: ['Hidden tests catch hard-coded answers', 'Time limits that pause for accessibility needs', 'Runs in the browser, nothing to install'],
    },
    {
      id: 'interview',
      label: 'Pair',
      title: 'Pair live in the same editor',
      body: 'Share a room link, code together with two cursors, run the tests and leave notes against the rubric while you talk.',
      points: ['Shared editor, terminal and whiteboard', 'Notes stay private to your reviewers', 'Replays for anyone who missed it'],
    },
    {
      id: 'report',
      label: 'Report',
      title: 'Decide on evidence, together',
      body: 'Every attempt becomes a report: score by skill, tests passed, a keystroke replay and an honest account of AI usage.',
      points: ['Skill scores against your rubric', 'Code playback at any speed', 'Integrity signals, never auto-rejection'],
    },
  ],
}

export let FEATURES = {
  eyebrow: 'Built for the AI era',
  title: 'Measure judgement, not memorisation',
  items: [
    { icon: 'sparkles', title: 'AI is allowed, and measured', body: 'Builders can ask the built-in assistant. We score whether they checked its answers, not whether they used it.' },
    { icon: 'shield', title: 'Fair by default', body: 'Structured rubrics, anonymised review and the same hidden tests for everyone who takes the challenge.' },
    { icon: 'play', title: 'Watch the work', body: 'Replay how a solution took shape: the first attempt, the failed run and the fix.' },
    { icon: 'library', title: `${QUESTION_COUNT} vetted questions`, body: 'Written by working engineers, checked against hidden tests and refreshed when they leak.' },
    { icon: 'gauge', title: 'Progress you can see', body: 'Every attempt is scored on visible and hidden tests, so builders know where they actually stand.' },
    { icon: 'plug', title: 'Fits your community', body: 'Share results and receive scores in the tools your community already uses. Single sign-on included on Growth.' },
  ],
}

/* Every figure here is counted from this workspace's database when the page loads. */
export let STATS = {
  note: "Live counts from this workspace's challenge database.",
  items: [
    { key: 'attempts' as const, label: 'Challenges completed' },
    { key: 'builders' as const, label: 'Builders who submitted' },
    { key: 'assessments' as const, label: 'Challenges built' },
    { key: 'questions' as const, label: 'Questions in the library' },
  ],
}

export let COMMUNITY = {
  eyebrow: 'For 7rayfi',
  title: 'A community of Moroccan builders',
  body: 'Practise on the same challenges the community uses, climb the weekly board and get invited to Twiza and roles that match what you can actually build.',
  cta: { label: 'Explore practice challenges', href: '/developers' },
}

/* Sample stories, not real quotes: the section says so on the page. */
export let TESTIMONIALS = {
  note: 'Sample stories written for this preview. Replace them with real community quotes before launch.',
  quotes: [
    { quote: 'We stopped arguing about profiles. The report shows the run that failed and the fix that followed, and that ends the debate.', name: 'Priya Raman', role: "Community maintainer, ZAW'IA" },
    { quote: 'Letting builders use the assistant was scary. Now it is the most useful signal we have: who reads the answer and who pastes it.', name: 'Tomás Ibarra', role: 'Lead builder, Twiza' },
    { quote: 'Our time to first accepted solution dropped from eleven days to four. Builders tell us it is the fairest challenge they have taken.', name: 'Grace Achieng', role: "Community lead, ZAW'IA" },
  ],
}

/* The landing page. Each block feeds one section; nothing here is a metric we cannot count. */
export let LAND = {
  eyebrow: 'Live challenge engine · Casablanca',
  h1a: 'HIRE THE',
  h1b: 'PROOF,',
  h1c: 'NOT THE PDF.',
  sub: 'Real coding challenges with hidden tests, recorded AI use and a report you can defend. For the builders of Morocco and the teams hiring them.',
  primary: { label: 'Take the sample challenge', href: '/demo' },
  secondary: { label: 'Read a report first', href: '/reports' },
  meta: ['16 questions in the library', '3 playable today', 'scored in 2 seconds'],
  telemetry: {
    title: 'attempt / live',
    note: 'A sample attempt, recorded the way every report is.',
    rows: [
      { k: 'builder', v: 'anonymous' },
      { k: 'challenge', v: 'merge-windows' },
      { k: 'visible', v: '3 / 4 passed' },
      { k: 'hidden', v: '2 on submit' },
      { k: 'prompts', v: '1 recorded' },
      { k: 'integrity', v: 'clean' },
    ],
  },
  bands: ['WRITE IT', 'RUN IT', 'SCORE IT', 'DEFEND IT'],
  split: {
    eyebrow: 'Two sides, one signal',
    title: 'One challenge. Both sides of the hire.',
    builders: {
      n: '01',
      kicker: 'For builders',
      word: 'BUILDERS',
      body: 'Practise the challenges teams actually send. Run the tests, keep the score, show the work.',
      points: ['The same problems the community sends', 'A score you can put on your profile', 'Hints before answers, always'],
      cta: { label: 'Start practising', href: '/developers' },
    },
    hiring: {
      n: '02',
      kicker: 'For hiring & talent',
      word: 'HIRING',
      body: 'Send one challenge instead of six interviews. Read the code, the failed run and the fix.',
      points: ['Build a challenge in minutes', 'Hidden tests stop pasted answers', 'Playback, prompts and integrity in one report'],
      cta: { label: 'Build a challenge', href: '/assessments' },
    },
  },
  flow: {
    eyebrow: 'The loop',
    title: 'Four moves, one honest signal',
    hint: 'Scroll to move through the loop',
    steps: [
      { n: '01', title: 'Write', body: 'A real editor, four visible tests and 25 to 45 focused minutes.', meta: 'editor / browser' },
      { n: '02', title: 'Run', body: 'Tests run in the tab. Hidden cases wait on the server, so hard-coded answers fail.', meta: 'tests / 2 s limit' },
      { n: '03', title: 'Score', body: 'Visible and hidden cases both count. Nobody reports their own score.', meta: 'runner / quickjs' },
      { n: '04', title: 'Decide', body: 'Code playback, every AI prompt and integrity signals. Never an auto-reject.', meta: 'report / evidence' },
    ],
  },
  signal: {
    eyebrow: 'Telemetry',
    title: 'Counted here, not invented',
  },
  close: {
    kicker: 'No résumé. No guess.',
    line1: 'SEND THE',
    line2: 'CHALLENGE.',
    sub: 'Twenty minutes of real work says more than a page of adjectives.',
    primary: { label: 'Try it yourself', href: '/demo' },
    secondary: { label: 'Request a demo', href: '/request-demo' },
  },
}

export let CTA = {
  title: "See your next great builder at work",
  sub: 'Take the sample challenge yourself, then read the report your community would get.',
  primary: { label: 'Try a sample challenge', href: '/demo' },
  secondary: { label: 'Request demo', href: '/request-demo' },
}

export let FOOTER = {
  blurb: 'Coding challenges, live pairing and challenge reports for the builders of Morocco.',
  columns: [
    { title: 'Product', links: [{ label: 'Live challenge', href: '/demo' }, { label: 'Question library', href: '/library' }, { label: 'Challenge builder', href: '/assessments' }, { label: 'Challenge reports', href: '/reports' }] },
    { title: 'Company', links: [{ label: 'Pricing', href: '/pricing' }, { label: 'Request demo', href: '/request-demo' }, { label: 'Sign up', href: '/signup' }] },
    { title: 'Community', links: [{ label: "ZAW'IA", href: 'https://zawia.tech' }, { label: 'Ai4X Academy', href: 'http://ai4x.academy/' }, { label: 'For developers', href: '/developers' }] },
    { title: 'Resources', links: [{ label: 'Style guide', href: '/styleguide' }, { label: 'Contact', href: `mailto:${'hello@zawia.tech'}` }] },
  ],
  newsletter: { title: 'Builder notes, monthly', placeholder: 'Email', button: 'Subscribe', done: 'Subscribed. The next issue lands on the first Tuesday.' },
  legal: "© 2026 ZAW'IA. An initiative of Ai4X (ai4x.academy), sponsored by Tardigrade SARL.",
}

export let PRICING = {
  title: 'Plans that grow with your community',
  sub: 'Every plan includes the full question library, the browser editor and challenge reports.',
  annualNote: 'Two months free',
  plans: [
    { id: 'starter', name: 'Starter', monthly: 0, annual: 0, blurb: 'For founders building their first team.', cta: 'Start free', features: ['5 challenges a month', '1 reviewer seat', 'Coding questions', 'Challenge reports'] },
    { id: 'team', name: 'Team', monthly: 249, annual: 207, blurb: 'For teams running a steady challenge loop.', cta: 'Start 14-day trial', featured: true, features: ['60 challenges a month', '5 reviewer seats', 'Live pairing with replay', 'AI-assisted questions', 'Community integrations'] },
    { id: 'enterprise', name: 'Enterprise', monthly: null, annual: null, blurb: 'For organisations building at scale.', cta: 'Talk to sales', features: ['Unlimited challenges', 'Unlimited seats', 'Custom questions and rubrics', 'Single sign-on and audit log', 'Dedicated community manager'] },
  ],
  compare: {
    columns: ['Starter', 'Team', 'Enterprise'],
    rows: [
      { label: 'Challenges per month', values: ['5', '60', 'Unlimited'] },
      { label: 'Reviewer seats', values: ['1', '5', 'Unlimited'] },
      { label: 'Question library', values: [true, true, true] },
      { label: 'Live pairing', values: [false, true, true] },
      { label: 'Code playback', values: [true, true, true] },
      { label: 'AI usage scoring', values: [false, true, true] },
      { label: 'Custom rubrics', values: [false, false, true] },
      { label: 'Single sign-on', values: [false, false, true] },
      { label: 'Support', values: ['Email', 'Priority email', 'Named manager'] },
    ],
  },
  faq: [
    { q: 'What counts as a challenge?', a: 'One builder taking one challenge. Retakes and practice runs by your own team are free.' },
    { q: 'Can builders really use AI?', a: 'If you allow it. Each question sets whether the assistant is on, and the report shows every prompt and what the builder did with the answer.' },
    { q: 'Which languages are supported?', a: 'Over 40, from Python and TypeScript to Rust and SQL. The sample challenge on this site runs JavaScript in your browser.' },
    { q: 'Do you store builder code?', a: 'For as long as you choose, from 30 days to 3 years, in the region you pick. Builders can ask for deletion at any time.' },
  ],
}

export let DEMO_REQUEST = {
  title: "See ZAW'IA with your own challenges",
  sub: 'A 30-minute call with an engineer on our team. Bring a challenge idea and we will build it together.',
  points: ['A tailored challenge for your community', 'A walkthrough of the challenge report', 'Pricing for your community size'],
  sizes: ['1–10 builders', '11–50 builders', '51–200 builders', '201–1,000 builders', 'Over 1,000 builders'],
  done: { title: 'Request received', body: 'We will email you within one working day to pick a time.' },
}

export let SIGNUP = {
  title: 'Create your workspace',
  sub: 'Free for your first five challenges. No card needed.',
  done: 'Workspace created. Opening your assessments…',
}

export let DEVELOPERS = {
  title: 'Practise on real community challenges',
  sub: 'The same problems the community sends builders, with tests you can run and hints when you are stuck.',
}

export let ASSISTANT = {
  name: 'Pair assistant',
  intro: 'I can explain the problem, suggest an approach or review your idea. I will not write the solution for you, and everything you ask appears in the report.',
  suggestions: ['Give me a hint', 'What edge cases matter?', 'What complexity should I aim for?', 'Just write the solution'],
  refuse: 'I cannot write the solution in an assessment, but I can get you unstuck. Tell me what you have tried, or ask for a hint.',
  edge: (labels: string[]) => `The visible tests cover: ${labels.join(', ')}. Hidden tests check the same rules on inputs you have not seen, so think about empty input, boundaries and values that repeat.`,
  explain: (fn: string) => `You are writing ${fn}. Start from the examples: work one through by hand, then write the loop that does what your hand did.`,
  noMore: 'That is all the hints I have. Run the tests and read the first failure closely; it usually points at the bug.',
  placeholder: 'Ask about the problem',
}

export let DEMO = {
  intro: {
    eyebrow: 'Sample challenge',
    title: 'Take the challenge your builders would see',
    sub: 'A real editor, tests that run in your browser and an assistant you are allowed to use. When you submit, you get the report your community would read.',
    rules: ['Your code runs in this browser tab, never on a server', 'Visible tests show their input; hidden tests do not', 'The assistant is allowed; every prompt is shown in the report', 'Progress saves as you type, so a reload is safe'],
    consent: 'I agree that my code, test runs and assistant prompts are recorded for this sample report.',
    start: 'Start challenge',
  },
  submitTitle: 'Submit your solution?',
  submitBody: (passed: number, total: number) => `Your last run passed ${passed} of ${total} visible tests. Hidden tests run when you submit, and you cannot edit afterwards.`,
}

export const CONTENT_EN = {
  BRAND, IMAGES, PRODUCT_MENU, NAV, NAV_ACTIONS, HERO, LOGOS, LOGO_CAPTION, SOLUTIONS, FEATURES, STATS, COMMUNITY, TESTIMONIALS, LAND, CTA, FOOTER, PRICING, DEMO_REQUEST, SIGNUP, DEVELOPERS, ASSISTANT, DEMO,
}

const CONTENT_FR: typeof CONTENT_EN = {
  ...CONTENT_EN,
  BRAND: { name: "ZAW'IA", tagline: 'Défis de code pour les bâtisseurs IA du Maroc', email: 'hello@zawia.tech' },
  NAV: [
    { label: 'Solutions', href: '/#solutions' },
    { label: 'Ressources', href: '/developers' },
    { label: 'Tarifs', href: '/pricing' },
  ],
  NAV_ACTIONS: { developers: { label: 'Pour les développeurs', href: '/developers' }, demo: { label: 'Demander une démo', href: '/request-demo' }, signup: { label: 'S’inscrire', href: '/signup' } },
  HERO: { lineOne: 'Des défis pour la façon dont les bâtisseurs construisent', lead: 'avec', human: 'humain', ai: 'IA', sub: 'Lancez de vrais défis de code, voyez comment les bâtisseurs travaillent avec l’IA, et grandissez sur des preuves plutôt que des CV.', cta: { label: 'Essayer un défi type', href: '/demo' } },
  LAND: {
    eyebrow: 'Moteur de défis · Casablanca',
    h1a: 'EMBAUCHEZ LA',
    h1b: 'PREUVE,',
    h1c: 'PAS LE CV.',
    sub: 'De vrais défis de code, des tests cachés, l’usage de l’IA enregistré et un rapport que vous pouvez défendre. Pour les bâtisseurs du Maroc et les équipes qui les recrutent.',
    primary: { label: 'Faire le défi type', href: '/demo' },
    secondary: { label: 'Lire un rapport', href: '/reports' },
    meta: ['16 questions dans la bibliothèque', '3 jouables aujourd’hui', 'notées en 2 secondes'],
    telemetry: {
      title: 'tentative / en direct',
      note: 'Une tentative d’exemple, enregistrée comme chaque rapport.',
      rows: [
        { k: 'bâtisseur', v: 'anonyme' },
        { k: 'défi', v: 'merge-windows' },
        { k: 'visibles', v: '3 / 4 réussis' },
        { k: 'cachés', v: '2 à la soumission' },
        { k: 'invites', v: '1 enregistrée' },
        { k: 'intégrité', v: 'propre' },
      ],
    },
    bands: ['ÉCRIRE', 'EXÉCUTER', 'NOTER', 'DÉFENDRE'],
    split: {
      eyebrow: 'Deux côtés, un seul signal',
      title: 'Un défi. Les deux côtés du recrutement.',
      builders: {
        n: '01',
        kicker: 'Pour les bâtisseurs',
        word: 'BÂTISSEURS',
        body: 'Entraînez-vous sur les défis que les équipes envoient vraiment. Lancez les tests, gardez le score, montrez le travail.',
        points: ['Les mêmes problèmes que la communauté', 'Un score à mettre sur votre profil', 'Des indices avant les réponses'],
        cta: { label: 'Commencer à s’entraîner', href: '/developers' },
      },
      hiring: {
        n: '02',
        kicker: 'Pour le recrutement',
        word: 'RECRUTEMENT',
        body: 'Envoyez un défi au lieu de six entretiens. Lisez le code, l’exécution échouée et la correction.',
        points: ['Un défi prêt en quelques minutes', 'Les tests cachés bloquent le copier-coller', 'Relecture, invites et intégrité dans un rapport'],
        cta: { label: 'Créer un défi', href: '/assessments' },
      },
    },
    flow: {
      eyebrow: 'La boucle',
      title: 'Quatre gestes, un signal honnête',
      hint: 'Faites défiler pour avancer',
      steps: [
        { n: '01', title: 'Écrire', body: 'Un vrai éditeur, quatre tests visibles et 25 à 45 minutes concentrées.', meta: 'éditeur / navigateur' },
        { n: '02', title: 'Exécuter', body: 'Les tests tournent dans l’onglet. Les cas cachés restent sur le serveur, donc les réponses codées en dur échouent.', meta: 'tests / limite 2 s' },
        { n: '03', title: 'Noter', body: 'Cas visibles et cachés comptent. Personne ne déclare son propre score.', meta: 'moteur / quickjs' },
        { n: '04', title: 'Décider', body: 'Relecture du code, chaque invite IA et les signaux d’intégrité. Jamais de rejet automatique.', meta: 'rapport / preuves' },
      ],
    },
    signal: { eyebrow: 'Télémétrie', title: 'Compté ici, pas inventé' },
    close: {
      kicker: 'Pas de CV. Pas de doute.',
      line1: 'ENVOYEZ LE',
      line2: 'DÉFI.',
      sub: 'Vingt minutes de travail réel disent plus qu’une page d’adjectifs.',
      primary: { label: 'Essayez vous-même', href: '/demo' },
      secondary: { label: 'Demander une démo', href: '/request-demo' },
    },
  },
  COMMUNITY: { eyebrow: 'Pour les 7rayfi', title: 'Une communauté de bâtisseurs marocains', body: 'Entraînez-vous sur les mêmes défis que la communauté.', cta: { label: 'Explorer les défis d’entraînement', href: '/developers' } },
  CTA: { title: 'Voyez votre prochain grand bâtisseur à l’œuvre', sub: 'Faites le défi type vous-même.', primary: { label: 'Essayer un défi type', href: '/demo' }, secondary: { label: 'Demander une démo', href: '/request-demo' } },
  FOOTER: { ...CONTENT_EN.FOOTER, blurb: 'Défis de code pour les bâtisseurs du Maroc.', newsletter: { title: 'Notes des bâtisseurs, chaque mois', placeholder: 'E-mail', button: 'S’abonner', done: 'Inscrit.' }, legal: "© 2026 ZAW'IA. Une initiative d’Ai4X." },
  DEVELOPERS: { title: 'Entraînez-vous sur de vrais défis communautaires', sub: 'Les mêmes problèmes que la communauté.' },
  SIGNUP: { title: 'Créez votre espace de travail', sub: 'Gratuit pour vos cinq premiers défis.', done: 'Espace créé.' },
}

const CONTENT_AR: typeof CONTENT_EN = {
  ...CONTENT_EN,
  BRAND: { name: "ZAW'IA", tagline: 'تحديات برمجية لبناة الذكاء الاصطناعي في المغرب', email: 'hello@zawia.tech' },
  NAV: [
    { label: 'الحلول', href: '/#solutions' },
    { label: 'الموارد', href: '/developers' },
    { label: 'الأسعار', href: '/pricing' },
  ],
  NAV_ACTIONS: { developers: { label: 'للمطورين', href: '/developers' }, demo: { label: 'طلب عرض', href: '/request-demo' }, signup: { label: 'التسجيل', href: '/signup' } },
  HERO: { lineOne: 'تحديات للطريقة التي يبني بها البناة', lead: 'مع', human: 'الإنسان', ai: 'الذكاء الاصطناعي', sub: 'أطلق تحديات برمجية حقيقية، وشاهد كيف يعمل البناة إلى جانب الذكاء الاصطناعي.', cta: { label: 'جرّب تحدياً نموذجياً', href: '/demo' } },
  LAND: {
    eyebrow: 'محرّك التحديات · الدار البيضاء',
    h1a: 'وظّف',
    h1b: 'الدليل،',
    h1c: 'لا السيرة.',
    sub: 'تحديات برمجية حقيقية مع اختبارات مخفية، وتسجيل لاستخدام الذكاء الاصطناعي، وتقرير يمكنك الدفاع عنه. لبناة المغرب والفِرق التي توظّفهم.',
    primary: { label: 'خُض التحدي النموذجي', href: '/demo' },
    secondary: { label: 'اقرأ تقريراً أولاً', href: '/reports' },
    meta: ['16 سؤالاً في المكتبة', '3 قابلة للتجربة اليوم', 'تُقيَّم في ثانيتين'],
    telemetry: {
      title: 'محاولة / مباشر',
      note: 'محاولة نموذجية، مسجّلة كما يُسجَّل كل تقرير.',
      rows: [
        { k: 'الباني', v: 'مجهول' },
        { k: 'التحدي', v: 'merge-windows' },
        { k: 'الظاهرة', v: '3 / 4 ناجحة' },
        { k: 'المخفية', v: '2 عند الإرسال' },
        { k: 'الأسئلة', v: '1 مسجّل' },
        { k: 'النزاهة', v: 'سليمة' },
      ],
    },
    bands: ['اكتب', 'شغّل', 'قيّم', 'دافع'],
    split: {
      eyebrow: 'جانبان، إشارة واحدة',
      title: 'تحدٍ واحد. جانبا التوظيف.',
      builders: {
        n: '01',
        kicker: 'للبناة',
        word: 'البناة',
        body: 'تدرّب على التحديات التي ترسلها الفرق فعلاً. شغّل الاختبارات، احتفظ بالنتيجة، وأظهر عملك.',
        points: ['نفس المشاكل التي يرسلها المجتمع', 'نتيجة تضعها في ملفك', 'تلميحات قبل الأجوبة'],
        cta: { label: 'ابدأ التدريب', href: '/developers' },
      },
      hiring: {
        n: '02',
        kicker: 'للتوظيف والمواهب',
        word: 'التوظيف',
        body: 'أرسل تحدياً واحداً بدل ست مقابلات. اقرأ الكود، والتشغيل الفاشل، والإصلاح.',
        points: ['تحدٍ جاهز في دقائق', 'الاختبارات المخفية توقف النسخ', 'إعادة التشغيل والأسئلة والنزاهة في تقرير'],
        cta: { label: 'أنشئ تحدياً', href: '/assessments' },
      },
    },
    flow: {
      eyebrow: 'الحلقة',
      title: 'أربع خطوات، إشارة صادقة',
      hint: 'مرّر للانتقال',
      steps: [
        { n: '01', title: 'اكتب', body: 'محرّر حقيقي، أربعة اختبارات ظاهرة، و25 إلى 45 دقيقة مركّزة.', meta: 'محرّر / المتصفح' },
        { n: '02', title: 'شغّل', body: 'تعمل الاختبارات في التبويب. الحالات المخفية تنتظر على الخادم، لذا تفشل الأجوبة الجاهزة.', meta: 'اختبارات / حدّ ثانيتين' },
        { n: '03', title: 'قيّم', body: 'تُحتسب الحالات الظاهرة والمخفية. لا أحد يقيّم نفسه.', meta: 'محرّك / quickjs' },
        { n: '04', title: 'قرّر', body: 'إعادة تشغيل الكود، وكل سؤال للذكاء الاصطناعي، وإشارات النزاهة. بلا رفض تلقائي.', meta: 'تقرير / أدلة' },
      ],
    },
    signal: { eyebrow: 'قياسات', title: 'محسوبة هنا، لا مُختلقة' },
    close: {
      kicker: 'لا سيرة. لا تخمين.',
      line1: 'أرسل',
      line2: 'التحدي.',
      sub: 'عشرون دقيقة من العمل الحقيقي تقول أكثر من صفحة صفات.',
      primary: { label: 'جرّبه بنفسك', href: '/demo' },
      secondary: { label: 'طلب عرض', href: '/request-demo' },
    },
  },
  COMMUNITY: { eyebrow: 'لـ 7rayfi', title: 'مجتمع من البناة المغاربة', body: 'درّب على نفس التحديات التي يستخدمها المجتمع.', cta: { label: 'استكشف تحديات التدريب', href: '/developers' } },
  CTA: { title: 'شاهد بانيك العظيم القادم في العمل', sub: 'خُض التحدي النموذجي بنفسك.', primary: { label: 'جرّب تحدياً نموذجياً', href: '/demo' }, secondary: { label: 'طلب عرض', href: '/request-demo' } },
  FOOTER: { ...CONTENT_EN.FOOTER, blurb: 'تحديات برمجية لبناة المغرب.', newsletter: { title: 'ملاحظات البناة، شهرياً', placeholder: 'بريد إلكتروني', button: 'اشترك', done: 'تم الاشتراك.' }, legal: "© 2026 ZAW'IA. مبادرة من Ai4X." },
  DEVELOPERS: { title: 'درّب على تحديات مجتمعية حقيقية', sub: 'نفس المشاكل التي يطرحها المجتمع.' },
  SIGNUP: { title: 'أنشئ مساحة عملك', sub: 'مجاني لأول خمسة تحديات.', done: 'تم إنشاء المساحة.' },
}


const CONTENT_BY_LOCALE: Record<Locale, typeof CONTENT_EN> = {
  en: CONTENT_EN,
  fr: CONTENT_FR,
  ar: CONTENT_AR,
}

export function getContent(locale: Locale) {
  return CONTENT_BY_LOCALE[locale] ?? CONTENT_EN
}

export function applyLocale(locale: Locale) {
  const c = getContent(locale)
  BRAND = c.BRAND
  IMAGES = c.IMAGES
  PRODUCT_MENU = c.PRODUCT_MENU
  NAV = c.NAV
  NAV_ACTIONS = c.NAV_ACTIONS
  HERO = c.HERO
  LAND = c.LAND
  LOGOS = c.LOGOS
  LOGO_CAPTION = c.LOGO_CAPTION
  SOLUTIONS = c.SOLUTIONS
  FEATURES = c.FEATURES
  STATS = c.STATS
  COMMUNITY = c.COMMUNITY
  TESTIMONIALS = c.TESTIMONIALS
  CTA = c.CTA
  FOOTER = c.FOOTER
  PRICING = c.PRICING
  DEMO_REQUEST = c.DEMO_REQUEST
  SIGNUP = c.SIGNUP
  DEVELOPERS = c.DEVELOPERS
  ASSISTANT = c.ASSISTANT
  DEMO = c.DEMO
}

import 'dotenv/config';
import crypto from 'crypto';
import { Prisma, PrismaClient, PresenceStatus, ConnectionStatus, PricingApprovalStatus, RefundMethod, RefundStatus } from '@prisma/client';

const prisma = new PrismaClient();

// ---------------------------------------------------------------------------
// Realistic Indian Astrology, Pooja & Customer Sample Data Pools
// ---------------------------------------------------------------------------

const FIRST_NAMES_M = [
  'Acharya Devrat', 'Pandit Rajesh', 'Shastri Vishwanath', 'Guru Raghavendra', 'Pt. Harishankar',
  'Acharya Siddharth', 'Pandit Mahendra', 'Pt. Suryakant', 'Acharya Aditya', 'Guru Narayanan',
  'Pandit Girish', 'Shastri Prabhat', 'Pt. Kameshwar', 'Acharya Vedant', 'Pandit Ashok',
  'Guru Dinesh', 'Pt. Madhav', 'Acharya Bhaskar', 'Pandit Lokesh', 'Shastri Omprakash',
  'Pt. Ramakant', 'Acharya Yogesh', 'Pandit Vinayak', 'Guru Shankar', 'Pt. Kailash',
  'Acharya Hemant', 'Pandit Subhash', 'Shastri Arvind', 'Pt. Chakradhar', 'Acharya Umesh'
];

const FIRST_NAMES_F = [
  'Acharya Gayatri', 'Mata Saraswati', 'Vidushi Meenakshi', 'Jyotishi Ananya', 'Dr. Kavita',
  'Acharya Vasundhara', 'Vidushi Radhika', 'Jyotishi Priyadarshini', 'Dr. Sunita', 'Acharya Devika',
  'Vidushi Sharda', 'Jyotishi Nandini', 'Dr. Madhuri', 'Acharya Kalpana', 'Vidushi Purnima',
  'Jyotishi Bhavna', 'Dr. Aparna', 'Acharya Deepika', 'Vidushi Shalini', 'Jyotishi Geetanjali'
];

const LAST_NAMES = [
  'Sharma', 'Shastri', 'Trivedi', 'Mishra', 'Dubey', 'Tiwari', 'Chaturvedi', 'Upadhyay',
  'Joshi', 'Kulkarni', 'Iyer', 'Pandey', 'Bhardwaj', 'Vashishtha', 'Agnihotri', 'Dixit',
  'Pathak', 'Tripathi', 'Bhattacharya', 'Deshmukh', 'Nair', 'Rao', 'Srivastava', 'Gautam'
];

const CUSTOMER_FIRST = [
  'Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan',
  'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Kiara', 'Pari', 'Myra', 'Riya', 'Kavya', 'Neha',
  'Rohan', 'Priya', 'Amit', 'Sneha', 'Vikram', 'Pooja', 'Rahul', 'Meera', 'Suresh', 'Deepa'
];

const CITIES: Array<{ city: string; state: string; lat: number; lng: number }> = [
  { city: 'Varanasi', state: 'Uttar Pradesh', lat: 25.3176, lng: 82.9739 },
  { city: 'Ujjain', state: 'Madhya Pradesh', lat: 23.1765, lng: 75.7885 },
  { city: 'Haridwar', state: 'Uttarakhand', lat: 29.9457, lng: 78.1642 },
  { city: 'Rishikesh', state: 'Uttarakhand', lat: 30.0869, lng: 78.2676 },
  { city: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873 },
  { city: 'New Delhi', state: 'Delhi', lat: 28.6139, lng: 77.2090 },
  { city: 'Mumbai', state: 'Maharashtra', lat: 19.0760, lng: 72.8777 },
  { city: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567 },
  { city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
  { city: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707 },
  { city: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714 },
  { city: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639 },
  { city: 'Ayodhya', state: 'Uttar Pradesh', lat: 26.7922, lng: 82.1998 },
  { city: 'Prayagraj', state: 'Uttar Pradesh', lat: 25.4358, lng: 81.8463 },
  { city: 'Nashik', state: 'Maharashtra', lat: 19.9975, lng: 73.7898 },
  { city: 'Tirupati', state: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192 }
];

const TRADITIONS = [
  'Parashari Vedic Jyotish', 'KP Astrology (Krishnamurti Paddhati)', 'Nadi Jyotish',
  'Lal Kitab Remedies', 'Jaimini Sutras', 'Bhrigu Nandi Nadi', 'Vastu & Feng Shui',
  'Tarot & Angelic Guidance', 'Chaldean Numerology', 'Prashna Kundli'
];

const QUALIFICATIONS = [
  'Jyotish Acharya, Sampurnanand Sanskrit University',
  'Ph.D. in Vedic Astrology, BHU Varanasi',
  'Jyotish Bhushan & Ratna, ICAS',
  'Shastri in Karmakand & Phalit Jyotish',
  'M.A. Sanskrit & Vedic Ganit, Rashtriya Sanskrit Sansthan',
  'Certified KP & Nadi Astrologer, Bhartiya Vidya Bhavan'
];

const AVATAR_IMAGES = [
  'https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=400&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80',
  'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=400&q=80',
  'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=400&q=80',
  'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=400&q=80',
  'https://images.unsplash.com/photo-1566492031773-4f4e44671857?auto=format&fit=crop&w=400&q=80'
];

const GALLERY_IMAGES = [
  'https://images.unsplash.com/photo-1561361513-2d000a50f0dc?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1582510003544-4d00b7f74220?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1609947017136-9daf32a5eb16?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1545126178-862cdb469409?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1590050752117-238cb0fb12b1?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=800&q=80'
];

const POOJA_TEMPLES = [
  { temple: 'Shri Kashi Vishwanath Dham', location: 'Varanasi, Uttar Pradesh' },
  { temple: 'Shri Mahakaleshwar Jyotirlinga', location: 'Ujjain, Madhya Pradesh' },
  { temple: 'Har Ki Pauri Ganga Ghat', location: 'Haridwar, Uttarakhand' },
  { temple: 'Trimbakeshwar Jyotirlinga Temple', location: 'Nashik, Maharashtra' },
  { temple: 'Shri Siddhivinayak Mandir', location: 'Mumbai, Maharashtra' },
  { temple: 'Baglamukhi Mata Peeth', location: 'Nalkheda, Madhya Pradesh' },
  { temple: 'Maa Kamakhya Shaktipeeth', location: 'Guwahati, Assam' },
  { temple: 'Shri Mangalnath Temple', location: 'Ujjain, Madhya Pradesh' },
  { temple: 'Navagraha Shani Shingnapur Dham', location: 'Ahmednagar, Maharashtra' },
  { temple: 'Shri Hanuman Garhi Mandir', location: 'Ayodhya, Uttar Pradesh' },
  { temple: 'Somnath Jyotirlinga Mandir', location: 'Prabhas Patan, Gujarat' },
  { temple: 'Shri Mahalakshmi Ambabai Temple', location: 'Kolhapur, Maharashtra' }
];

const POOJA_BASE_TITLES = [
  'Maha Rudrabhishek & Shiv Panchakshar Anushthan',
  'Kaal Sarp Dosh Nivaran Mahapooja',
  'Navagraha Shanti & Graha Dosh Nivaran Yagya',
  'Maa Baglamukhi Shatru Nashak & Vijay Hawan',
  'Mangal Dosh & Bhat Pooja Vidhi',
  'Shani Sade Sati & Dhaiya Shanti Tailabhishek',
  'Shri Maha Lakshmi Kuber Dhan Vriddhi Yagya',
  'Santan Gopal Krishna Mantra Jaap & Hawan',
  'Maha Mrityunjaya 11,000 Jaap & Arogya Anushthan',
  'Vastu Shanti & Griha Pravesh Raksha Pooja',
  'Pitra Dosh Nivaran & Narayan Nagbali Shanti',
  'Saraswati Vidya Prapti & Exam Success Anushthan',
  'Rahu-Ketu Grahan Dosh Shanti Mahayagya',
  'Vivah Badha Nivaran Katyayani Devi Pooja',
  'Sankat Mochan Hanuman Sundarkand & Chola Seva',
  'Satyanarayan Katha & Family Harmony Mahapooja',
  'Chandi Path & Durga Saptashati Navarna Hawan',
  'Kanakadhara Stotram & Vyapar Vriddhi Pooja',
  'Guru Chandal Dosh Nivaran Brihaspati Pooja',
  'Sudarshan Narasimha Raksha Kavach Hawan'
];

const POOJA_VARIANTS = [
  'Pradosh Special', 'Amavasya Vishesh', 'Purnima Sankalp', 'Somvar Vishesh',
  'Shukravar Siddhi', 'Mangalvar Vishesh', 'Ekadashi Mahotsav', 'Navratri Siddhi',
  'Kashi Parampara', 'Ujjain Tantra Vidhi', 'Vedic 11-Pandit', 'Vedic 21-Pandit',
  'Sankalp & Prasad Seva', 'Live Garbhagriha Seva'
];

const ASTRO_REVIEW_TEXTS = [
  'Very accurate predictions about my career switch and timeline. Simple, practical remedies that actually helped.',
  'Deep knowledge of Vedic astrology and Dasha analysis. Listened patiently and answered every single question clearly.',
  'Wonderful session! Explained my Kundli placements in simple Hindi and gave calm, reassuring guidance.',
  'Remarkably spot-on about my marriage timing and family dynamics. Highly recommend for genuine consultation.',
  'No fear-mongering at all—only honest astrological insight and affordable spiritual remedies. Grateful!',
  'Best consultation I have had so far. Every point matched my past events before moving to future guidance.',
  'Clear explanation of Sade Sati transit and business prospects. Felt very positive after talking to Guruji.',
  'Very compassionate and knowledgeable astrologer. Worth every rupee spent in the wallet.'
];

const POOJA_REVIEW_TEXTS = [
  'Received live HD video link on time, Acharya ji pronounced our entire family Gotra clearly during Sankalp. Blessed Prasad arrived safely!',
  'Authentic temple ritual performed with full devotion and Vedic mantras. Felt immense peace watching the live Aarti.',
  'Seamless booking experience from start to finish. High-quality energized Prasad and sacred thread delivered within 5 days.',
  'Our family felt deeply blessed attending the live Rudrabhishek from home. Pandit ji explained every step beautifully.',
  'Very transparent and spiritual service. We noticed positive changes in family peace right after the Navagraha Shanti Hawan.',
  'Timely updates, clear audio during live streaming, and genuine temple Sankalp. Will definitely book again!'
];

const pick = <T>(arr: T[], idx: number): T => arr[idx % arr.length];
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

async function main() {
  const startedAt = Date.now();
  console.log('🚀 Starting comprehensive FaithTechAPI database seeding (250+ major tables, 15-20+ all other tables)...');

  // =========================================================================
  // 1. MASTER LOOKUP TABLES (Roles, Permissions, Languages, Specializations, Services, Categories, DMS)
  // =========================================================================

  // 1a. Roles (15+ roles; keep core IDs 1-5 untouched)
  const roleNames = [
    'CUSTOMER', 'ASTROLOGER', 'ADMIN', 'SUPER_ADMIN', 'SUPPORT_EXECUTIVE',
    'FINANCE_ADMIN', 'PRIEST', 'CONTENT_MODERATOR', 'OPERATIONS_MANAGER',
    'MARKETING_ADMIN', 'AUDITOR', 'PRIEST_COORDINATOR', 'QUALITY_ANALYST',
    'PARTNER_MANAGER', 'FINANCE_VIEWER'
  ];
  await prisma.roles.createMany({
    data: roleNames.map((role_name) => ({ role_name })),
    skipDuplicates: true
  });
  const allRoles = await prisma.roles.findMany({ orderBy: { role_id: 'asc' } });
  const roleByName = new Map(allRoles.map((r) => [r.role_name, r.role_id]));

  // 1b. User Permissions (15+)
  const permissionList = [
    ['ASTRO_VIEW', 'View Astrologers'],
    ['ASTRO_APPROVE', 'Approve Astrologer Onboarding'],
    ['ASTRO_SUSPEND', 'Suspend Astrologer Account'],
    ['PRICING_REVIEW', 'Review Service Pricing Requests'],
    ['WALLET_VIEW', 'View Customer Wallets'],
    ['WALLET_ADJUST', 'Apply Wallet Credit/Debit Adjustments'],
    ['REFUND_CONFIG', 'Manage Refund Configurations'],
    ['REFUND_APPROVE', 'Approve & Settle Refunds'],
    ['POOJA_MANAGE', 'Create & Publish Poojas'],
    ['POOJA_BOOKING_MANAGE', 'Manage Pooja Bookings & Priests'],
    ['REVIEW_MODERATE', 'Moderate Customer Reviews'],
    ['SUPPORT_MANAGE', 'Manage Support Tickets'],
    ['PRESENCE_OVERRIDE', 'Override Astrologer Presence'],
    ['FINANCE_RECONCILE', 'View Reconciliation & Financial Reports'],
    ['USER_AUDIT', 'Inspect User Audit & Security Logs']
  ];
  await prisma.user_permissions.createMany({
    data: permissionList.map(([permission_code, permission_name]) => ({ permission_code, permission_name })),
    skipDuplicates: true
  });
  const allPerms = await prisma.user_permissions.findMany();
  const adminRoleId = roleByName.get('ADMIN') ?? 3;
  const superAdminRoleId = roleByName.get('SUPER_ADMIN') ?? 4;
  await prisma.role_permissions.createMany({
    data: [
      ...allPerms.map((p) => ({ role_id: superAdminRoleId, permission_id: p.permission_id })),
      ...allPerms.slice(0, 12).map((p) => ({ role_id: adminRoleId, permission_id: p.permission_id }))
    ],
    skipDuplicates: true
  });

  // 1c. Languages (15)
  const languageNames = [
    'Hindi', 'English', 'Sanskrit', 'Gujarati', 'Bengali',
    'Marathi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam',
    'Punjabi', 'Odia', 'Bhojpuri', 'Rajasthani', 'Assamese'
  ];
  await prisma.languages.createMany({
    data: languageNames.map((language_name) => ({ language_name })),
    skipDuplicates: true
  });
  const allLanguages = await prisma.languages.findMany({ orderBy: { language_id: 'asc' } });

  // 1d. Specializations (16)
  const specializationNames = [
    'Vedic Astrology', 'Kundli Matching & Vivah', 'Tarot & Intuitive Reading', 'Vastu Shastra',
    'Numerology', 'KP Astrology', 'Lal Kitab Remedies', 'Nadi Astrology',
    'Palmistry & Hast Rekha', 'Face Reading & Samudrika', 'Prashna Kundli', 'Career & Business Astrology',
    'Marriage & Relationship', 'Gemstone & Rudraksha', 'Muhurat Selection', 'Medical Astrology'
  ];
  await prisma.specializations.createMany({
    data: specializationNames.map((specialization_name) => ({ specialization_name })),
    skipDuplicates: true
  });
  const allSpecs = await prisma.specializations.findMany({ orderBy: { specialization_id: 'asc' } });

  // 1e. Pooja Categories (15)
  const poojaCategorySeeds = [
    { name: 'Shiv & Rudrabhishek', code: 'SHIV_POOJA', desc: 'Sacred Shiva Abhishek and Rudram rituals for peace and protection', sort: 1 },
    { name: 'Dosha Nivaran', code: 'DOSHA_NIVARAN', desc: 'Kaal Sarp, Mangal, Pitra & Grahan Dosh pacification rituals', sort: 2 },
    { name: 'Wealth & Prosperity', code: 'WEALTH_PROSPERITY', desc: 'Lakshmi, Kuber & Kanakadhara Yagyas for abundance', sort: 3 },
    { name: 'Navagraha Shanti', code: 'NAVAGRAHA_SHANTI', desc: 'Planetary pacification for Shani, Rahu, Ketu, Guru & Mangal', sort: 4 },
    { name: 'Marriage & Relationships', code: 'MARRIAGE_HARMONY', desc: 'Katyayani, Swayamvara Parvati & Vivah Badha Nivaran rituals', sort: 5 },
    { name: 'Health & Longevity', code: 'HEALTH_LONGEVITY', desc: 'Maha Mrityunjaya & Dhanvantari healing Anushthans', sort: 6 },
    { name: 'Career & Education', code: 'CAREER_EDUCATION', desc: 'Saraswati, Ganesh & Surya rituals for exam & career growth', sort: 7 },
    { name: 'Protection & Tantra Shanti', code: 'PROTECTION_SHAKTI', desc: 'Baglamukhi, Narasimha & Kal Bhairav Raksha Hawan', sort: 8 },
    { name: 'Vastu & Griha Shanti', code: 'VASTU_GRIHA', desc: 'Home purification, Vastu Dosh Nivaran & Satyanarayan Katha', sort: 9 },
    { name: 'Progeny & Santan Prapti', code: 'SANTAN_PRAPTI', desc: 'Santan Gopal Mantra Jaap and Garbha Raksha blessings', sort: 10 },
    { name: 'Festival & Ekadashi Seva', code: 'FESTIVAL_SEVA', desc: 'Auspicious Purnima, Amavasya, Pradosh & Ekadashi Sankalps', sort: 11 },
    { name: 'Shakti & Devi Anushthan', code: 'DEVI_ANUSHTHAN', desc: 'Chandi Path, Durga Saptashati & Lalita Sahasranama Yagya', sort: 12 },
    { name: 'Hanuman & Sankat Mochan', code: 'HANUMAN_SEVA', desc: 'Sundarkand Path, Bajrang Baan & Chola Arpan Seva', sort: 13 },
    { name: 'Pitra & Ancestral Peace', code: 'PITRA_SHANTI', desc: 'Tripindi Shraddha, Tarpan & Pitra Gayatri Shanti Pooja', sort: 14 },
    { name: 'Temple Chadhava & Bhog', code: 'TEMPLE_CHADHAVA', desc: 'Direct Sanctum Sanctorum offerings and Annadanam Seva', sort: 15 }
  ];
  for (const c of poojaCategorySeeds) {
    await prisma.pooja_categories.upsert({
      where: { code: c.code },
      create: {
        name: c.name,
        code: c.code,
        description: c.desc,
        image_url: pick(GALLERY_IMAGES, c.sort),
        is_active: true,
        sort_order: c.sort
      },
      update: {}
    });
  }
  const allPoojaCats = await prisma.pooja_categories.findMany({ where: { is_active: true }, orderBy: { sort_order: 'asc' } });

  // 1f. Consultations master (15)
  const existingConsultTypes = await prisma.consultations.findMany();
  if (existingConsultTypes.length < 15) {
    const consultTypes = [
      'CHAT', 'VOICE_CALL', 'VIDEO_CALL', 'LIVE_SESSION', 'KUNDLI_ANALYSIS',
      'MATCHMAKING', 'VASTU_REVIEW', 'TAROT_READING', 'NUMEROLOGY_REPORT',
      'PALMISTRY_READING', 'GEMSTONE_CONSULTATION', 'MUHURAT_PLANNING',
      'ANNUAL_VARSHPHAL', 'CAREER_FORECAST', 'BABY_NAMING'
    ];
    const existingSet = new Set(existingConsultTypes.map((c) => c.consultation_type));
    const toAdd = consultTypes.filter((t) => !existingSet.has(t));
    if (toAdd.length > 0) {
      await prisma.consultations.createMany({ data: toAdd.map((consultation_type) => ({ consultation_type })) });
    }
  }
  const allConsultationTypes = await prisma.consultations.findMany();

  // 1g. Service Master (15)
  const existingServices = await prisma.service_master.findMany();
  const existingSvcCodes = new Set(existingServices.map((s) => (s.service_code || '').toUpperCase()));
  const extraServices = [
    { service_name: 'Kundli Matching Consultation', service_code: 'MATCHMAKING', pricing_unit: 'PER_SESSION', min_allowed_price: 150 },
    { service_name: 'Vastu Home Audit', service_code: 'VASTU_AUDIT', pricing_unit: 'PER_SESSION', min_allowed_price: 500 },
    { service_name: 'Tarot Card Reading', service_code: 'TAROT_READING', pricing_unit: 'PER_MINUTE', min_allowed_price: 15 },
    { service_name: 'Numerology Name Correction', service_code: 'NUMEROLOGY', pricing_unit: 'PER_SESSION', min_allowed_price: 250 },
    { service_name: 'Palmistry Consultation', service_code: 'PALMISTRY', pricing_unit: 'PER_MINUTE', min_allowed_price: 15 },
    { service_name: 'Gemstone Recommendation', service_code: 'GEMSTONE', pricing_unit: 'PER_SESSION', min_allowed_price: 200 },
    { service_name: 'Muhurat Selection', service_code: 'MUHURAT', pricing_unit: 'PER_SESSION', min_allowed_price: 250 },
    { service_name: 'Annual Varshphal Report', service_code: 'VARSHPHAL', pricing_unit: 'PER_SESSION', min_allowed_price: 350 },
    { service_name: 'Prashna Horary Reading', service_code: 'PRASHNA', pricing_unit: 'PER_MINUTE', min_allowed_price: 20 }
  ].filter((s) => !existingSvcCodes.has(s.service_code));
  if (extraServices.length > 0) {
    await prisma.service_master.createMany({
      data: extraServices.map((s) => ({
        service_name: s.service_name,
        service_code: s.service_code,
        pricing_unit: s.pricing_unit,
        min_allowed_price: s.min_allowed_price,
        max_discount_percentage: 75,
        status: 1
      }))
    });
  }
  const allServices = await prisma.service_master.findMany({ orderBy: { service_master_id: 'asc' } });
  const serviceByCode = new Map(allServices.map((s) => [(s.service_code || '').toUpperCase(), s]));

  // =========================================================================
  // 2. USERS (360+ total: 260 Astrologers + 80 Customers + 20 Admins)
  // =========================================================================
  const TARGET_ASTROLOGERS = 260;
  const TARGET_CUSTOMERS = 80;
  const TARGET_ADMINS = 20;

  // Ensure 20 Admin users
  const existingAdmins = await prisma.admin_details.findMany();
  const adminUsersToCreate = Math.max(0, TARGET_ADMINS - existingAdmins.length);
  for (let i = 1; i <= adminUsersToCreate; i++) {
    const idx = existingAdmins.length + i;
    const mobile = `+91980000${String(idx).padStart(4, '0')}`;
    const u = await prisma.users.upsert({
      where: { mobile_no: mobile },
      create: {
        mobile_no: mobile,
        country_code: '+91',
        email: `admin${idx}@dharmadarshan.in`,
        full_name: `Admin Officer ${idx}`,
        gender: idx % 2 === 0 ? 'FEMALE' : 'MALE',
        is_mobile_verified: true,
        is_email_verified: true,
        is_active: true,
        status: 'ACTIVE',
        wallet_balance: 0
      },
      update: {}
    });
    await prisma.admin_details.upsert({
      where: { user_id: u.user_id },
      create: {
        user_id: u.user_id,
        employee_code: `DD-ADM-${String(idx).padStart(3, '0')}`,
        first_name: 'Admin',
        last_name: `Officer ${idx}`,
        designation: idx <= 3 ? 'Senior Finance & Ops Lead' : 'Operations Executive',
        department: idx % 2 === 0 ? 'Finance & Refunds' : 'Astrologer Operations',
        profile_image: pick(AVATAR_IMAGES, idx),
        is_super_admin: idx <= 2
      },
      update: {}
    });
    await prisma.user_roles.createMany({
      data: [
        { user_id: u.user_id, role_id: adminRoleId },
        ...(idx <= 5 ? [{ user_id: u.user_id, role_id: roleByName.get('FINANCE_ADMIN') ?? adminRoleId }] : [])
      ],
      skipDuplicates: true
    });
  }
  const allAdmins = await prisma.admin_details.findMany({ orderBy: { admin_detail_id: 'asc' } });
  const primaryAdminUserId = allAdmins[0].user_id;

  // Ensure 80+ Customer users
  const existingCustCount = await prisma.customer_details.count();
  const custNeeded = Math.max(0, TARGET_CUSTOMERS - existingCustCount);
  if (custNeeded > 0) {
    const newCustMobiles: string[] = [];
    const custUserRows: any[] = [];
    for (let i = 1; i <= custNeeded; i++) {
      const idx = existingCustCount + i;
      const mobile = `+91970000${String(idx).padStart(4, '0')}`;
      newCustMobiles.push(mobile);
      const firstName = pick(CUSTOMER_FIRST, idx);
      const lastName = pick(LAST_NAMES, idx + 3);
      custUserRows.push({
        mobile_no: mobile,
        country_code: '+91',
        email: `devotee${idx}@dharmadarshan.in`,
        full_name: `${firstName} ${lastName}`,
        gender: idx % 2 === 0 ? 'FEMALE' : 'MALE',
        date_of_birth: new Date(1985 + (idx % 18), idx % 12, 1 + (idx % 27)),
        profile_image: pick(AVATAR_IMAGES, idx),
        is_mobile_verified: true,
        is_email_verified: true,
        is_active: true,
        status: 'ACTIVE',
        wallet_balance: 500 + (idx % 10) * 150
      });
    }
    await prisma.users.createMany({ data: custUserRows, skipDuplicates: true });
    const createdCustUsers = await prisma.users.findMany({ where: { mobile_no: { in: newCustMobiles } } });
    const customerRoleId = roleByName.get('CUSTOMER') ?? 1;
    await prisma.user_roles.createMany({
      data: createdCustUsers.map((u) => ({ user_id: u.user_id, role_id: customerRoleId })),
      skipDuplicates: true
    });
    await prisma.customer_details.createMany({
      data: createdCustUsers.map((u, idx) => {
        const parts = (u.full_name || 'Devotee User').split(' ');
        const loc = pick(CITIES, idx);
        return {
          user_id: u.user_id,
          first_name: parts[0],
          last_name: parts.slice(1).join(' ') || 'Devotee',
          gender: u.gender || 'MALE',
          date_of_birth: u.date_of_birth || new Date(1992, 4, 15),
          place_of_birth: `${loc.city}, ${loc.state}`,
          marital_status: idx % 2 === 0 ? 'MARRIED' : 'SINGLE',
          occupation: idx % 3 === 0 ? 'Software Engineer' : idx % 3 === 1 ? 'Business Owner' : 'Healthcare Professional',
          profile_image: u.profile_image,
          preferred_language: idx % 2 === 0 ? 'Hindi' : 'English',
          referral_code: `DDREF${String(u.user_id).padStart(5, '0')}`,
          total_recharge: 1500 + (idx % 8) * 500,
          total_spent: 600 + (idx % 6) * 200
        };
      }),
      skipDuplicates: true
    });
  }
  const allCustomers = await prisma.customer_details.findMany({
    include: { users_customer_details_user_idTousers: true },
    orderBy: { customer_profile_id: 'asc' }
  });
  console.log(`✅ Customers ready: ${allCustomers.length}, Admins ready: ${allAdmins.length}`);

  // =========================================================================
  // 3. ASTROLOGERS (260+) + GALLERY + PRICING + AVAILABILITY + PRESENCE + SPECS + LANGUAGES
  // =========================================================================
  const existingAstroCount = await prisma.astrologers.count();
  const astroNeeded = Math.max(0, TARGET_ASTROLOGERS - existingAstroCount);
  const astroRoleId = roleByName.get('ASTROLOGER') ?? 2;

  if (astroNeeded > 0) {
    const astroMobiles: string[] = [];
    const astroUserRows: any[] = [];
    for (let i = 1; i <= astroNeeded; i++) {
      const idx = existingAstroCount + i;
      const mobile = `+91960000${String(idx).padStart(4, '0')}`;
      astroMobiles.push(mobile);
      const isFemale = idx % 3 === 0;
      const firstName = isFemale ? pick(FIRST_NAMES_F, idx) : pick(FIRST_NAMES_M, idx);
      const lastName = pick(LAST_NAMES, idx * 7 + 2);
      const displayName = `${firstName} ${lastName}`;
      astroUserRows.push({
        mobile_no: mobile,
        country_code: '+91',
        email: `astrologer${idx}@dharmadarshan.in`,
        full_name: displayName,
        gender: isFemale ? 'FEMALE' : 'MALE',
        is_mobile_verified: true,
        is_email_verified: true,
        profile_image: pick(AVATAR_IMAGES, idx),
        is_active: true,
        status: 'ACTIVE',
        wallet_balance: 2500 + (idx % 12) * 500
      });
    }
    await prisma.users.createMany({ data: astroUserRows, skipDuplicates: true });
    const createdAstroUsers = await prisma.users.findMany({
      where: { mobile_no: { in: astroMobiles } },
      orderBy: { user_id: 'asc' }
    });
    await prisma.user_roles.createMany({
      data: createdAstroUsers.map((u) => ({ user_id: u.user_id, role_id: astroRoleId })),
      skipDuplicates: true
    });

    const astroRows = createdAstroUsers.map((u, offset) => {
      const idx = existingAstroCount + offset + 1;
      const loc = pick(CITIES, idx);
      const tradition = pick(TRADITIONS, idx);
      const qual = pick(QUALIFICATIONS, idx);
      const chatRate = 15 + (idx % 12) * 5;
      const callRate = chatRate + 5;
      const videoRate = chatRate + 20;
      const isOnline = idx % 3 !== 0; // ~67% online
      const isBusy = isOnline && idx % 9 === 0;
      const isFeatured = idx <= 40 || idx % 10 === 0;
      const isRecommended = idx % 4 === 0;
      const avgRating = Number((4.2 + ((idx * 17) % 80) / 100).toFixed(2));
      return {
        user_id: u.user_id,
        display_name: u.full_name || `Acharya Jyotish ${idx}`,
        legal_name: u.full_name || `Acharya Jyotish ${idx}`,
        gender: u.gender || 'MALE',
        experience_years: 4 + (idx % 24),
        qualification: qual,
        about_me: `Renowned ${tradition} practitioner from ${loc.city} with ${4 + (idx % 24)} years of experience guiding devotees in marriage, career, business, health, and spiritual remedies.`,
        profile_image: pick(AVATAR_IMAGES, idx),
        cover_image: pick(GALLERY_IMAGES, idx),
        chat_rate: chatRate,
        call_rate: callRate,
        video_rate: videoRate,
        commission_percentage: 20,
        avg_rating: avgRating,
        total_reviews: 12 + (idx % 90),
        total_chat_minutes: 400 + (idx % 50) * 120,
        total_call_minutes: 300 + (idx % 40) * 90,
        total_video_minutes: 100 + (idx % 20) * 45,
        total_earnings: 45000 + (idx % 30) * 12500,
        is_online: isOnline,
        is_busy: isBusy,
        is_verified: true,
        verification_date: new Date(Date.now() - (idx % 180) * 86400000),
        onboarding_status: 'APPROVED',
        astrology_tradition: tradition,
        city: loc.city,
        state: loc.state,
        country: 'India',
        timezone: 'Asia/Kolkata',
        submitted_at: new Date(Date.now() - ((idx % 180) + 5) * 86400000),
        reviewed_at: new Date(Date.now() - (idx % 180) * 86400000),
        reviewed_by: primaryAdminUserId,
        total_consultations: 120 + (idx % 60) * 35,
        is_recommended: isRecommended,
        is_featured: isFeatured,
        response_time_minutes: 1 + (idx % 4),
        waiting_list_count: isBusy ? 1 + (idx % 3) : 0,
        profile_badges: [
          { code: 'VERIFIED', label: 'Verified Acharya' },
          ...(isFeatured ? [{ code: 'TOP_RATED', label: 'Top Rated' }] : []),
          ...(idx % 5 === 0 ? [{ code: 'RISING_STAR', label: 'Devotee Favorite' }] : [])
        ]
      };
    });
    await prisma.astrologers.createMany({ data: astroRows, skipDuplicates: true });
  }

  const allAstrologers = await prisma.astrologers.findMany({ orderBy: { astrologer_id: 'asc' } });
  console.log(`✅ Astrologers ready: ${allAstrologers.length}`);

  // 3a. Astrologer Specializations & Languages (every astrologer gets 2-3 of each)
  const astroSpecRows: Array<{ astrologer_id: bigint; specialization_id: number }> = [];
  const astroLangRows: Array<{ astrologer_id: bigint; language_id: number }> = [];
  for (let i = 0; i < allAstrologers.length; i++) {
    const aId = allAstrologers[i].astrologer_id;
    astroSpecRows.push(
      { astrologer_id: aId, specialization_id: allSpecs[i % allSpecs.length].specialization_id },
      { astrologer_id: aId, specialization_id: allSpecs[(i + 3) % allSpecs.length].specialization_id },
      { astrologer_id: aId, specialization_id: allSpecs[(i + 7) % allSpecs.length].specialization_id }
    );
    astroLangRows.push(
      { astrologer_id: aId, language_id: allLanguages[0].language_id }, // Hindi
      { astrologer_id: aId, language_id: allLanguages[1].language_id }, // English
      { astrologer_id: aId, language_id: allLanguages[(i % (allLanguages.length - 2)) + 2].language_id }
    );
  }
  await prisma.astrologer_specializations.createMany({ data: astroSpecRows, skipDuplicates: true });
  await prisma.astrologer_languages.createMany({ data: astroLangRows, skipDuplicates: true });

  // 3b. Astrologer Gallery (every astrologer gets at least 2 active gallery photos -> 520+ total)
  const existingGalleryByAstro = new Set(
    (await prisma.astrologer_gallery.findMany({ select: { astrologer_id: true } })).map((g) => g.astrologer_id.toString())
  );
  const galleryRows: any[] = [];
  for (let i = 0; i < allAstrologers.length; i++) {
    const astro = allAstrologers[i];
    if (!existingGalleryByAstro.has(astro.astrologer_id.toString())) {
      galleryRows.push(
        {
          astrologer_id: astro.astrologer_id,
          image_url: pick(GALLERY_IMAGES, i),
          title: 'Sacred Consultation Sanctum',
          caption: `${astro.display_name} performing Vedic Kundli & Panchang analysis`,
          display_order: 1,
          is_active: true
        },
        {
          astrologer_id: astro.astrologer_id,
          image_url: pick(GALLERY_IMAGES, i + 2),
          title: 'Vedic Award & Temple Felicitation',
          caption: `Recognized for excellence in ${astro.astrology_tradition || 'Vedic Jyotish'}`,
          display_order: 2,
          is_active: true
        }
      );
    }
  }
  if (galleryRows.length > 0) {
    await prisma.astrologer_gallery.createMany({ data: galleryRows });
  }

  // 3c. Astrologer Availability (every astrologer gets 3 weekly slots -> 780+ total)
  const availRows: any[] = [];
  for (let i = 0; i < allAstrologers.length; i++) {
    const aId = allAstrologers[i].astrologer_id;
    availRows.push(
      { astrologer_id: aId, day_of_week: 1, start_time: '09:00:00', end_time: '13:00:00', slot_duration_minutes: 15, is_active: true, timezone: 'Asia/Kolkata' },
      { astrologer_id: aId, day_of_week: 3, start_time: '16:00:00', end_time: '21:00:00', slot_duration_minutes: 15, is_active: true, timezone: 'Asia/Kolkata' },
      { astrologer_id: aId, day_of_week: 6, start_time: '10:00:00', end_time: '19:00:00', slot_duration_minutes: 15, is_active: true, timezone: 'Asia/Kolkata' }
    );
  }
  await prisma.astrologer_availability.createMany({ data: availRows, skipDuplicates: true });

  // 3d. Astrologer Availability Exceptions (25+)
  if ((await prisma.astrologer_availability_exceptions.count()) < 25) {
    await prisma.astrologer_availability_exceptions.createMany({
      data: allAstrologers.slice(0, 25).map((a, idx) => ({
        astrologer_id: a.astrologer_id,
        exception_date: new Date(Date.now() + (idx + 3) * 86400000),
        is_available: idx % 2 === 0,
        start_time: '10:00:00',
        end_time: '14:00:00',
        reason: idx % 2 === 0 ? 'Special Muhurat extended hours' : 'Temple Sankalp ceremony'
      }))
    });
  }

  // 3e. Astrologer Documents, Qualifications, KYC, Status History (30+ each)
  if ((await prisma.astrologer_documents.count()) < 30) {
    await prisma.astrologer_documents.createMany({
      data: allAstrologers.slice(0, 30).map((a, idx) => ({
        astrologer_id: a.astrologer_id,
        document_type: idx % 2 === 0 ? 'IDENTITY_PROOF' : 'JYOTISH_DEGREE',
        document_name: idx % 2 === 0 ? 'Aadhaar Verification Copy' : 'Jyotish Acharya Certificate',
        file_url: `https://cdn.dharmadarshan.in/docs/astro_${a.astrologer_id}_${idx}.pdf`,
        file_size: 245000 + idx * 1024,
        mime_type: 'application/pdf',
        verification_status: 'VERIFIED',
        verified_by: primaryAdminUserId,
        verified_at: new Date()
      }))
    });
  }
  if ((await prisma.astrologer_qualifications.count()) < 30) {
    await prisma.astrologer_qualifications.createMany({
      data: allAstrologers.slice(0, 30).map((a, idx) => ({
        astrologer_id: a.astrologer_id,
        qualification_name: pick(QUALIFICATIONS, idx),
        institution: idx % 2 === 0 ? 'Sampurnanand Sanskrit University, Varanasi' : 'Banaras Hindu University',
        year_of_completion: 2005 + (idx % 16),
        description: 'Completed formal certification in Phalit Jyotish, Ganit & Vedic Karmakand',
        certificate_url: `https://cdn.dharmadarshan.in/certs/qual_${a.astrologer_id}.pdf`,
        verification_status: 'VERIFIED',
        verified_by: primaryAdminUserId,
        verified_on: new Date()
      }))
    });
  }
  if ((await prisma.astrologer_kyc.count()) < 30) {
    const existingKycAstros = new Set(
      (await prisma.astrologer_kyc.findMany({ select: { astrologer_id: true } })).map((k) => k.astrologer_id.toString())
    );
    const kycRows = allAstrologers
      .filter((a) => !existingKycAstros.has(a.astrologer_id.toString()))
      .slice(0, 30)
      .map((a, idx) => ({
        astrologer_id: a.astrologer_id,
        pan_number: `ABCDE${String(1000 + idx)}F`,
        aadhaar_number: `XXXX-XXXX-${String(2000 + idx)}`,
        account_holder_name: a.display_name,
        account_number: `3000100200${String(idx).padStart(4, '0')}`,
        bank_name: idx % 2 === 0 ? 'State Bank of India' : 'HDFC Bank',
        ifsc_code: idx % 2 === 0 ? 'SBIN0001234' : 'HDFC0000456',
        verification_status: 'VERIFIED',
        approved_by: primaryAdminUserId,
        approved_on: new Date(),
        payout_method: 'BANK_TRANSFER',
        upi_id: `astro${a.astrologer_id}@upi`
      }));
    if (kycRows.length > 0) await prisma.astrologer_kyc.createMany({ data: kycRows });
  }
  if ((await prisma.astrologer_status_history.count()) < 30) {
    await prisma.astrologer_status_history.createMany({
      data: allAstrologers.slice(0, 30).map((a) => ({
        astrologer_id: a.astrologer_id,
        from_status: 'UNDER_REVIEW',
        to_status: 'APPROVED',
        actor_id: primaryAdminUserId,
        actor_role: 'ADMIN',
        reason: 'KYC, Jyotish credentials, and sample interview approved'
      }))
    });
  }

  // 3f. Astrologer Service Pricing (3 services × 260 astrologers = 780+ rows!)
  const chatSvc = serviceByCode.get('CHAT');
  const voiceSvc = serviceByCode.get('VOICE_CALL');
  const videoSvc = serviceByCode.get('VIDEO_CALL');
  const pricingRows: any[] = [];
  for (let i = 0; i < allAstrologers.length; i++) {
    const a = allAstrologers[i];
    const hasOffer = i % 3 === 0;
    const chatBase = Number(a.chat_rate ?? 20) || 20;
    const callBase = Number(a.call_rate ?? 25) || 25;
    const videoBase = Number(a.video_rate ?? 40) || 40;

    const makePricing = (svcType: string, svcId: number | null, base: number, applyOffer: boolean) => {
      const offer = applyOffer ? Math.max(5, Math.round(base * 0.8)) : null;
      const discAmt = offer !== null ? Number((base - offer).toFixed(2)) : 0;
      const discPct = offer !== null ? Number(((discAmt / base) * 100).toFixed(2)) : 0;
      return {
        astrologer_id: a.astrologer_id,
        service_master_id: svcId,
        service_type: svcType,
        base_price: base,
        offer_price: offer,
        discount_amount: discAmt,
        discount_percentage: discPct,
        currency: 'INR',
        pricing_unit: 'PER_MINUTE',
        approval_status: PricingApprovalStatus.APPROVED,
        is_active: true,
        effective_from: offer !== null ? new Date(Date.now() - 86400000) : null,
        effective_until: offer !== null ? new Date(Date.now() + 90 * 86400000) : null
      };
    };

    pricingRows.push(
      makePricing('CHAT', chatSvc?.service_master_id ?? null, chatBase, hasOffer),
      makePricing('VOICE_CALL', voiceSvc?.service_master_id ?? null, callBase, hasOffer && i % 2 === 0),
      makePricing('VIDEO_CALL', videoSvc?.service_master_id ?? null, videoBase, false)
    );
  }
  await prisma.astrologer_service_pricing.createMany({ data: pricingRows, skipDuplicates: true });

  // 3g. Astrologer Pricing Requests & History (25+ / 30+)
  if ((await prisma.astrologer_pricing_requests.count()) < 25) {
    const prCount = await prisma.astrologer_pricing_requests.count();
    const toCreate = 25 - prCount;
    const reqRows: any[] = [];
    for (let i = 0; i < toCreate; i++) {
      const a = allAstrologers[(i + 5) % allAstrologers.length];
      const base = Number(a.chat_rate ?? 25) || 25;
      const proposed = Math.max(5, Math.round(base * 0.8));
      const discAmt = base - proposed;
      const discPct = Number(((discAmt / base) * 100).toFixed(2));
      const status = i % 3 === 0 ? PricingApprovalStatus.PENDING : i % 3 === 1 ? PricingApprovalStatus.APPROVED : PricingApprovalStatus.REJECTED;
      const checker = status === PricingApprovalStatus.PENDING ? null : primaryAdminUserId === a.user_id ? allAdmins[1].user_id : primaryAdminUserId;
      reqRows.push({
        astrologer_id: a.astrologer_id,
        service_master_id: chatSvc?.service_master_id ?? null,
        service_type: 'CHAT',
        current_base_price: base,
        current_offer_price: null,
        proposed_offer_price: proposed,
        discount_amount: discAmt,
        discount_percentage: discPct,
        currency: 'INR',
        reason: 'Festival special devotee discount campaign',
        status,
        maker_user_id: a.user_id,
        checker_user_id: checker,
        approved_at: status === PricingApprovalStatus.APPROVED ? new Date() : null,
        rejected_at: status === PricingApprovalStatus.REJECTED ? new Date() : null,
        admin_remarks: status === PricingApprovalStatus.APPROVED ? 'Approved for seasonal promotion' : null,
        rejection_reason: status === PricingApprovalStatus.REJECTED ? 'Discount exceeds campaign window' : null
      });
    }
    await prisma.astrologer_pricing_requests.createMany({ data: reqRows });
  }
  if ((await prisma.astrologer_pricing_history.count()) < 30) {
    await prisma.astrologer_pricing_history.createMany({
      data: allAstrologers.slice(0, 30).map((a) => ({
        astrologer_id: a.astrologer_id,
        service_master_id: chatSvc?.service_master_id ?? null,
        service_type: 'CHAT',
        old_base_price: Number(a.chat_rate ?? 25),
        new_base_price: Number(a.chat_rate ?? 25),
        old_offer_price: null,
        new_offer_price: Math.max(5, Math.round(Number(a.chat_rate ?? 25) * 0.8)),
        changed_by_user_id: primaryAdminUserId,
        action: 'APPROVED',
        remarks: 'Initial approved service pricing seeded'
      }))
    });
  }

  // 3h. Astrologer Presence (260+), Device Sessions (260+), Presence Logs (260+)
  const now = new Date();
  await prisma.astrologer_presence.createMany({
    data: allAstrologers.map((a, idx) => {
      const online = Boolean(a.is_online);
      const busy = Boolean(a.is_busy);
      const onBreak = !online && idx % 6 === 0;
      const status: PresenceStatus = busy
        ? PresenceStatus.ON_CHAT
        : online
          ? PresenceStatus.ONLINE
          : onBreak
            ? PresenceStatus.ON_BREAK
            : PresenceStatus.OFFLINE;
      return {
        astrologer_id: a.astrologer_id,
        status,
        connection_status: online || busy ? ConnectionStatus.CONNECTED : ConnectionStatus.DISCONNECTED,
        is_available: online && !busy,
        is_on_break: onBreak,
        break_reason: onBreak ? 'Afternoon Puja & Rest' : null,
        last_heartbeat_at: online || busy ? now : new Date(Date.now() - 3600000),
        last_online_at: now,
        last_offline_at: online ? null : new Date(Date.now() - 3600000)
      };
    }),
    skipDuplicates: true
  });

  await prisma.astrologer_device_sessions.createMany({
    data: allAstrologers.map((a, idx) => ({
      astrologer_id: a.astrologer_id,
      device_id: `astro-dev-${a.astrologer_id}`,
      socket_session_id: `sock_${a.astrologer_id}_${idx}`,
      is_connected: Boolean(a.is_online),
      last_heartbeat_at: now,
      connected_at: new Date(Date.now() - 1800000),
      disconnected_at: a.is_online ? null : new Date(Date.now() - 600000)
    })),
    skipDuplicates: true
  });

  if ((await prisma.astrologer_presence_logs.count()) < 260) {
    await prisma.astrologer_presence_logs.createMany({
      data: allAstrologers.map((a) => ({
        astrologer_id: a.astrologer_id,
        previous_status: PresenceStatus.OFFLINE,
        new_status: a.is_online ? PresenceStatus.ONLINE : PresenceStatus.OFFLINE,
        changed_by: `ASTROLOGER:${a.astrologer_id}`,
        reason: 'Scheduled availability shift started'
      }))
    });
  }
  console.log('✅ Astrologer sub-tables (gallery, pricing, availability, presence, specs, languages) seeded.');

  // =========================================================================
  // 4. PRIESTS (20+), POOJAS (260+), PACKAGES (780+), ADDONS (520+), SLOTS (780+), QUOTES (25+), BOOKINGS (260+)
  // =========================================================================
  const existingPriestsCount = await prisma.priests.count();
  if (existingPriestsCount < 20) {
    const priestsToAdd = 20 - existingPriestsCount;
    await prisma.priests.createMany({
      data: Array.from({ length: priestsToAdd }, (_, i) => {
        const idx = existingPriestsCount + i + 1;
        const t = pick(POOJA_TEMPLES, idx);
        return {
          name: `${pick(FIRST_NAMES_M, idx)} ${pick(LAST_NAMES, idx + 4)}`,
          phone: `+91950000${String(idx).padStart(4, '0')}`,
          email: `priest${idx}@dharmadarshan.in`,
          qualification: 'Karmakand Acharya & Vedic Purohit',
          temple_affiliation: `${t.temple}, ${t.location}`,
          experience_years: 10 + (idx % 18),
          rating: Number((4.75 + (idx % 24) / 100).toFixed(2)),
          is_active: true
        };
      })
    });
  }
  const allPriests = await prisma.priests.findMany({ orderBy: { created_at: 'asc' } });

  const TARGET_POOJAS = 260;
  const existingPoojaCount = await prisma.poojas.count();
  const poojasNeeded = Math.max(0, TARGET_POOJAS - existingPoojaCount);
  if (poojasNeeded > 0) {
    const poojaRows: any[] = [];
    for (let i = 1; i <= poojasNeeded; i++) {
      const idx = existingPoojaCount + i;
      const baseTitle = pick(POOJA_BASE_TITLES, idx);
      const variant = pick(POOJA_VARIANTS, Math.floor(idx / POOJA_BASE_TITLES.length) + idx);
      const t = pick(POOJA_TEMPLES, idx);
      const cat = pick(allPoojaCats, idx);
      const priest = pick(allPriests, idx);
      const title = `${baseTitle} — ${variant} #${idx}`;
      const slug = `${baseTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${idx}`;
      poojaRows.push({
        category_id: cat.category_id,
        title,
        slug,
        short_description: `Perform authentic ${baseTitle} at ${t.temple} (${t.location}) with personalized Name & Gotra Sankalp and live HD darshan.`,
        description: `Experience the sacred Vedic power of ${baseTitle} performed by learned Acharyas at ${t.temple}, ${t.location}. Every devotee receives personalized Sankalp recitation, live streaming access, and consecrated temple Prasad dispatched via Speed Post.`,
        significance: `Mentioned in ancient Puranas and Agamas, this sacred ritual harmonizes planetary energies, removes karmic obstacles, and invites divine grace into the devotee's household.`,
        benefits: [
          'Removes planetary doshas and long-standing karmic obstacles',
          'Attracts prosperity, career stability, and household harmony',
          'Provides spiritual protection, mental peace, and positive aura',
          'Includes personalized Name & Gotra Sankalp with blessed temple Prasad'
        ],
        ritual_steps: [
          'Sankalp & Deep Prajwalan: Priest invokes Lord Ganesha and pronounces your family Name & Gotra.',
          'Panchamrit Abhishekam: Sacred bathing of deity with Gangajal, cow milk, curd, honey, and ghee.',
          'Vedic Mantra Jaap & Archana: Chanting of 108 sacred mantras with fresh Bilva, Tulsi, and flowers.',
          'Maha Hawan & Purnahuti: Consecrated fire offerings with pure desi cow ghee and herbal samagri.',
          'Maha Aarti & Prasad Dispatch: Grand camphor Aarti followed by Speed Post Prasad delivery.'
        ],
        samagri_info: 'All authentic temple samagri, pure cow ghee, Gangajal, Bilva patra, flowers, and consecrated Prasad kit are included.',
        instructions: 'Join the live stream 5 minutes prior to start time. Keep a clean mind, sit facing East/North, and listen to your Sankalp.',
        supported_languages: ['Hindi', 'Sanskrit', 'English'],
        delivery_modes: ['ONLINE', 'TEMPLE'],
        temple_name: t.temple,
        temple_location: t.location,
        image_url: pick(GALLERY_IMAGES, idx),
        banner_url: pick(GALLERY_IMAGES, idx + 1),
        duration_minutes: 60 + (idx % 3) * 30,
        lead_time_hours: 24,
        cancellation_cutoff_hours: 24,
        reschedule_cutoff_hours: 12,
        status: 'PUBLISHED',
        is_featured: idx <= 35 || idx % 12 === 0,
        is_scheduled: true,
        tag: idx % 4 === 0 ? "Today's Special Ritual" : idx % 4 === 1 ? 'Most Booked' : idx % 4 === 2 ? 'Live From Temple' : 'Auspicious Muhurat',
        rating: Number((4.5 + ((idx * 13) % 50) / 100).toFixed(2)),
        total_reviews: 10 + (idx % 60),
        total_participants: 850 + (idx % 40) * 75,
        primary_priest_id: priest.priest_id,
        live_streaming_available: true,
        gallery_images: [
          { url: pick(GALLERY_IMAGES, idx), title: `${t.temple} Sanctum` },
          { url: pick(GALLERY_IMAGES, idx + 2), title: 'Sacred Vedic Hawan & Aarti' }
        ],
        included_items: [
          { icon: 'scroll', title: 'Personalized Sankalp', description: 'Your family Name & Gotra chanted live by Acharya' },
          { icon: 'video', title: 'HD Live Stream & Recording', description: 'Watch live in-app and download video recording' },
          { icon: 'box', title: 'Temple Prasad Delivery', description: 'Energized Prasad, Gangajal & Raksha Sutra via Speed Post' }
        ]
      });
    }
    await prisma.poojas.createMany({ data: poojaRows, skipDuplicates: true });
  }

  const allPoojas = await prisma.poojas.findMany({ where: { status: 'PUBLISHED' }, orderBy: { created_at: 'asc' } });
  console.log(`✅ Poojas ready: ${allPoojas.length}`);

  // 4a. Pooja Packages (every pooja gets 3 active tiers -> 780+ packages)
  const existingPkgPoojas = new Set(
    (await prisma.pooja_packages.findMany({ select: { pooja_id: true } })).map((p) => p.pooja_id)
  );
  const pkgRows: any[] = [];
  for (let i = 0; i < allPoojas.length; i++) {
    const p = allPoojas[i];
    if (!existingPkgPoojas.has(p.pooja_id)) {
      const base = 551 + (i % 10) * 150;
      pkgRows.push(
        {
          pooja_id: p.pooja_id,
          package_code: 'INDIVIDUAL',
          title: 'Individual Sankalp Seva',
          description: 'Sankalp for 1 devotee with live video link and blessed temple Prasad',
          price: base,
          discount_price: base - 50,
          currency: 'INR',
          duration_minutes: 60,
          max_devotees: 1,
          samagri_included: true,
          priest_level: 'SENIOR_ACHARYA',
          delivery_mode: 'ONLINE',
          is_active: true
        },
        {
          pooja_id: p.pooja_id,
          package_code: 'PARTNER',
          title: 'Couple / Partner Sankalp Seva',
          description: 'Joint Sankalp for 2 devotees with Vedic Hawan and Prasad box',
          price: base + 550,
          discount_price: base + 450,
          currency: 'INR',
          duration_minutes: 75,
          max_devotees: 2,
          samagri_included: true,
          priest_level: 'SENIOR_ACHARYA',
          delivery_mode: 'ONLINE',
          is_active: true
        },
        {
          pooja_id: p.pooja_id,
          package_code: 'FAMILY',
          title: 'Family Maha Sankalp + Bhog Seva',
          description: 'Complete family Sankalp (up to 6 members) with Maha Aarti, Bhog offering & deluxe Prasad kit',
          price: base + 1450,
          discount_price: base + 1250,
          currency: 'INR',
          duration_minutes: 90,
          max_devotees: 6,
          samagri_included: true,
          priest_level: 'CHIEF_ACHARYA',
          delivery_mode: 'ONLINE',
          is_active: true
        }
      );
    }
  }
  if (pkgRows.length > 0) await prisma.pooja_packages.createMany({ data: pkgRows });
  const allPackages = await prisma.pooja_packages.findMany({ where: { is_active: true } });
  const firstPkgByPooja = new Map<string, (typeof allPackages)[0]>();
  for (const pkg of allPackages) {
    if (!firstPkgByPooja.has(pkg.pooja_id)) firstPkgByPooja.set(pkg.pooja_id, pkg);
  }

  // 4b. Pooja Addons (every pooja gets 2 addons -> 520+ addons)
  const existingAddonPoojas = new Set(
    (await prisma.pooja_addons.findMany({ select: { pooja_id: true } })).map((a) => a.pooja_id)
  );
  const addonRows: any[] = [];
  for (const p of allPoojas) {
    if (!existingAddonPoojas.has(p.pooja_id)) {
      addonRows.push(
        {
          pooja_id: p.pooja_id,
          title: 'Gau Seva & Brahmin Bhojan Dakshina',
          description: 'Sacred cow feeding & Brahmin dakshina offered in your family name',
          price: 251,
          max_quantity: 5,
          is_active: true
        },
        {
          pooja_id: p.pooja_id,
          title: 'Energized Rudraksha & Copper Yantra Kit',
          description: 'Sanctified in Garbhagriha during your pooja and shipped with Prasad',
          price: 451,
          max_quantity: 3,
          is_active: true
        }
      );
    }
  }
  if (addonRows.length > 0) await prisma.pooja_addons.createMany({ data: addonRows });

  // 4c. Pooja Slots (every pooja gets 3 future slots -> 780+ slots)
  const slotRows: any[] = [];
  const baseDate = new Date();
  baseDate.setHours(0, 0, 0, 0);
  for (let i = 0; i < allPoojas.length; i++) {
    const p = allPoojas[i];
    for (let d = 1; d <= 3; d++) {
      const slotDate = new Date(baseDate.getTime() + (d + (i % 5)) * 86400000);
      slotRows.push({
        pooja_id: p.pooja_id,
        slot_date: slotDate,
        start_time: d === 1 ? '07:00:00' : d === 2 ? '11:00:00' : '18:00:00',
        end_time: d === 1 ? '08:30:00' : d === 2 ? '12:30:00' : '19:30:00',
        timezone: 'Asia/Kolkata',
        max_capacity: 15,
        booked_count: d % 4,
        status: 'AVAILABLE',
        is_active: true
      });
    }
  }
  await prisma.pooja_slots.createMany({ data: slotRows, skipDuplicates: true });
  const allSlots = await prisma.pooja_slots.findMany({ take: 500 });
  const firstSlotByPooja = new Map<string, (typeof allSlots)[0]>();
  for (const s of allSlots) {
    if (!firstSlotByPooja.has(s.pooja_id)) firstSlotByPooja.set(s.pooja_id, s);
  }

  // 4d. Pooja Quotes (25+)
  if ((await prisma.pooja_quotes.count()) < 25) {
    const quoteRows: any[] = [];
    for (let i = 0; i < 25; i++) {
      const cust = pick(allCustomers, i);
      const pooja = pick(allPoojas, i);
      const pkg = firstPkgByPooja.get(pooja.pooja_id) || allPackages[0];
      const slot = firstSlotByPooja.get(pooja.pooja_id);
      const basePrice = Number(pkg.price);
      quoteRows.push({
        user_id: cust.user_id,
        pooja_id: pooja.pooja_id,
        package_id: pkg.package_id,
        slot_id: slot?.slot_id ?? null,
        is_scheduled: true,
        preferred_date: new Date(Date.now() + (i + 2) * 86400000),
        preferred_time: '09:00',
        delivery_mode: 'ONLINE',
        addons_json: [],
        devotees_json: [{ name: cust.users_customer_details_user_idTousers.full_name, gotra: 'Bharadwaj' }],
        sankalp_details_json: { gotra: 'Bharadwaj', wish: 'Family peace & prosperity' },
        base_price: basePrice,
        addons_total: 0,
        taxes: 0,
        discount: 50,
        total_price: Math.max(100, basePrice - 50),
        currency: 'INR',
        expires_at: new Date(Date.now() + 7 * 86400000),
        is_consumed: i % 2 === 0
      });
    }
    await prisma.pooja_quotes.createMany({ data: quoteRows });
  }

  // 4e. Pooja Bookings (260+) & Pooja Booking Audit (260+)
  const existingBookingCount = await prisma.pooja_bookings.count();
  const bookingsNeeded = Math.max(0, 260 - existingBookingCount);
  if (bookingsNeeded > 0) {
    const bookingRows: any[] = [];
    for (let i = 1; i <= bookingsNeeded; i++) {
      const idx = existingBookingCount + i;
      const cust = pick(allCustomers, idx);
      const pooja = pick(allPoojas, idx);
      const pkg = firstPkgByPooja.get(pooja.pooja_id) || allPackages[0];
      const slot = firstSlotByPooja.get(pooja.pooja_id);
      const priest = pick(allPriests, idx);
      const total = Number(pkg.discount_price ?? pkg.price);
      const statuses = ['CONFIRMED', 'COMPLETED', 'CONFIRMED', 'COMPLETED', 'PENDING_PAYMENT', 'CANCELLED', 'REFUNDED'];
      const status = pick(statuses, idx);
      bookingRows.push({
        booking_number: `PB-2026-${String(10000 + idx)}`,
        user_id: cust.user_id,
        pooja_id: pooja.pooja_id,
        package_id: pkg.package_id,
        slot_id: slot?.slot_id ?? null,
        is_scheduled: true,
        scheduled_date: new Date(Date.now() + ((idx % 20) + 1) * 86400000),
        scheduled_time: '09:00',
        pooja_link: `https://live.dharmadarshan.in/pooja/pb-${10000 + idx}`,
        delivery_mode: 'ONLINE',
        status,
        price_snapshot: { basePrice: Number(pkg.price), discount: 50, totalPrice: total, currency: 'INR' },
        package_snapshot: { packageId: pkg.package_id, title: pkg.title, maxDevotees: pkg.max_devotees },
        devotees: [{ name: cust.users_customer_details_user_idTousers.full_name || 'Devotee', gotra: 'Kashyap' }],
        sankalp_details: { gotra: 'Kashyap', nakshatra: 'Rohini', purpose: 'Health, Prosperity & Peace' },
        customer_address: `${10 + idx} Temple Road, ${pick(CITIES, idx).city}, India`,
        priest_id: priest.priest_id,
        live_stream_url: `https://stream.dharmadarshan.in/watch/pb-${10000 + idx}`,
        cancellation_reason: status === 'CANCELLED' || status === 'REFUNDED' ? 'Schedule changed due to family travel' : null,
        cancellation_fee: 0,
        refund_amount: status === 'REFUNDED' ? total : 0,
        refund_status: status === 'REFUNDED' ? 'SUCCESS' : null,
        feedback_rating: status === 'COMPLETED' ? 5 : null,
        feedback_comment: status === 'COMPLETED' ? 'Divine experience and authentic Vedic ritual.' : null
      });
    }
    await prisma.pooja_bookings.createMany({ data: bookingRows, skipDuplicates: true });
  }
  const allBookings = await prisma.pooja_bookings.findMany({ orderBy: { created_at: 'desc' } });

  if ((await prisma.pooja_booking_audit.count()) < 260) {
    const existingAudited = new Set(
      (await prisma.pooja_booking_audit.findMany({ select: { booking_id: true } })).map((a) => a.booking_id)
    );
    const auditRows = allBookings
      .filter((b) => !existingAudited.has(b.booking_id))
      .map((b) => ({
        booking_id: b.booking_id,
        from_status: 'PENDING_PAYMENT',
        to_status: b.status,
        actor_id: b.user_id,
        actor_role: 'CUSTOMER',
        reason: `Booking transitioned to ${b.status}`,
        metadata: { bookingNumber: b.booking_number, transactionId: `PAY_${b.booking_number}` }
      }));
    if (auditRows.length > 0) await prisma.pooja_booking_audit.createMany({ data: auditRows });
  }
  console.log(`✅ Pooja packages, addons, slots & bookings seeded (${allBookings.length} bookings).`);

  // =========================================================================
  // 5. COMMON REVIEWS (600+ total: 320+ ASTROLOGER + 320+ POOJA) + SYNC RATINGS
  // =========================================================================
  const existingAstroReviews = await prisma.common_reviews.count({ where: { review_type: 'ASTROLOGER' } });
  const existingPoojaReviews = await prisma.common_reviews.count({ where: { review_type: 'POOJA' } });

  const reviewRows: any[] = [];
  if (existingAstroReviews < 320) {
    // Guarantee EVERY astrologer has at least 1 review + top astrologers get multiple reviews
    const totalNeeded = Math.max(allAstrologers.length, 320);
    for (let i = 0; i < totalNeeded; i++) {
      const astro = allAstrologers[i % allAstrologers.length];
      const cust = pick(allCustomers, i);
      const loc = pick(CITIES, i);
      const rating = i % 15 === 0 ? 3 : i % 4 === 0 ? 4 : 5;
      reviewRows.push({
        customer_id: cust.user_id,
        review_type: 'ASTROLOGER',
        astrologer_id: astro.astrologer_id,
        service_id: String((i % 3) + 1), // 1=Call, 2=Video, 3=Chat
        pooja_id: null,
        booking_id: `SEED_ASTRO_REV_${astro.astrologer_id}_${i + 1}`,
        rating,
        review_text: pick(ASTRO_REVIEW_TEXTS, i),
        reviewer_name: cust.users_customer_details_user_idTousers.full_name || `Devotee ${i + 1}`,
        reviewer_city: loc.city,
        is_anonymous: i % 10 === 0,
        is_verified_purchase: true,
        review_status: 'APPROVED',
        created_at: new Date(Date.now() - (i % 90) * 86400000)
      });
    }
  }

  if (existingPoojaReviews < 320) {
    const totalNeeded = Math.max(allPoojas.length, 320);
    for (let i = 0; i < totalNeeded; i++) {
      const pooja = allPoojas[i % allPoojas.length];
      const cust = pick(allCustomers, i + 7);
      const loc = pick(CITIES, i + 3);
      const rating = i % 18 === 0 ? 4 : 5;
      reviewRows.push({
        customer_id: cust.user_id,
        review_type: 'POOJA',
        astrologer_id: null,
        service_id: null,
        pooja_id: pooja.pooja_id,
        booking_id: `SEED_POOJA_REV_${i + 1}`,
        rating,
        review_text: pick(POOJA_REVIEW_TEXTS, i),
        reviewer_name: cust.users_customer_details_user_idTousers.full_name || `Devotee ${i + 1}`,
        reviewer_city: loc.city,
        is_anonymous: i % 12 === 0,
        is_verified_purchase: true,
        review_status: 'APPROVED',
        created_at: new Date(Date.now() - (i % 75) * 86400000)
      });
    }
  }
  if (reviewRows.length > 0) {
    await prisma.common_reviews.createMany({ data: reviewRows, skipDuplicates: true });
  }

  // Sync exact avg_rating & total_reviews on astrologers and poojas using SQL batch update
  await prisma.$executeRawUnsafe(`
    UPDATE astrologers a
    SET avg_rating = sub.avg_r, total_reviews = sub.cnt
    FROM (
      SELECT astrologer_id, ROUND(AVG(rating)::numeric, 2) AS avg_r, COUNT(*)::int AS cnt
      FROM common_reviews
      WHERE review_type = 'ASTROLOGER' AND review_status = 'APPROVED' AND astrologer_id IS NOT NULL
      GROUP BY astrologer_id
    ) sub
    WHERE a.astrologer_id = sub.astrologer_id;
  `);
  await prisma.$executeRawUnsafe(`
    UPDATE poojas p
    SET rating = sub.avg_r, total_reviews = sub.cnt
    FROM (
      SELECT pooja_id, ROUND(AVG(rating)::numeric, 2) AS avg_r, COUNT(*)::int AS cnt
      FROM common_reviews
      WHERE review_type = 'POOJA' AND review_status = 'APPROVED' AND pooja_id IS NOT NULL
      GROUP BY pooja_id
    ) sub
    WHERE p.pooja_id = sub.pooja_id;
  `);
  console.log(`✅ Common reviews seeded & synced (total: ${await prisma.common_reviews.count()}).`);

  // =========================================================================
  // 6. WALLETS (300+), ACCOUNTS (900+), TRANSACTIONS (350+), ALLOCATIONS, LEDGER, HOLDS, LOTS, PLANS, PAYMENTS
  // =========================================================================
  const allUsers = await prisma.users.findMany({ orderBy: { user_id: 'asc' } });
  await prisma.wallets.createMany({
    data: allUsers.map((u, idx) => ({
      user_id: u.user_id,
      balance: 750 + (idx % 12) * 250,
      currency: 'INR',
      held_balance: 0,
      status: 'ACTIVE'
    })),
    skipDuplicates: true
  });
  const allWallets = await prisma.wallets.findMany({ orderBy: { wallet_id: 'asc' } });

  // Ensure all 3 sub-accounts exist for every wallet
  const walletAccountRows: any[] = [];
  for (const w of allWallets) {
    const total = Number(w.balance ?? 750);
    const promo = Math.min(100, Math.round(total * 0.1));
    const refund = Math.min(50, Math.round(total * 0.05));
    const real = Number(Math.max(0, total - promo - refund).toFixed(2));
    walletAccountRows.push(
      { wallet_id: w.wallet_id, account_type: 'REAL', balance: real, currency: 'INR', status: 'ACTIVE' },
      { wallet_id: w.wallet_id, account_type: 'PROMOTIONAL', balance: promo, currency: 'INR', status: 'ACTIVE' },
      { wallet_id: w.wallet_id, account_type: 'REFUND', balance: refund, currency: 'INR', status: 'ACTIVE' }
    );
  }
  await prisma.wallet_accounts.createMany({ data: walletAccountRows, skipDuplicates: true });

  // Sync users.wallet_balance = wallets.balance
  await prisma.$executeRawUnsafe(`
    UPDATE users u SET wallet_balance = w.balance FROM wallets w WHERE u.user_id = w.user_id;
  `);

  // Wallet Recharge Plans (12 active plans)
  if ((await prisma.wallet_recharge_plans.count()) < 12) {
    const planSeeds = [
      { name: 'Mini Pack ₹50', amount: 50, bonus: 5, popular: false, order: 1 },
      { name: 'Starter Pack ₹100', amount: 100, bonus: 15, popular: false, order: 2 },
      { name: 'Value Pack ₹200', amount: 200, bonus: 40, popular: true, order: 3 },
      { name: 'Popular Pack ₹500', amount: 500, bonus: 100, popular: true, order: 4 },
      { name: 'Silver Pack ₹1,000', amount: 1000, bonus: 225, popular: true, order: 5 },
      { name: 'Gold Pack ₹2,000', amount: 2000, bonus: 500, popular: false, order: 6 },
      { name: 'Platinum Pack ₹3,000', amount: 3000, bonus: 800, popular: false, order: 7 },
      { name: 'Royal Pack ₹5,000', amount: 5000, bonus: 1500, popular: false, order: 8 },
      { name: 'Devotee Special ₹251', amount: 251, bonus: 51, popular: false, order: 9 },
      { name: 'Shubh Labh ₹501', amount: 501, bonus: 111, popular: false, order: 10 },
      { name: 'Mahotsav ₹1,100', amount: 1100, bonus: 251, popular: false, order: 11 },
      { name: 'VIP Seva ₹10,000', amount: 10000, bonus: 3000, popular: false, order: 12 }
    ];
    const existingNames = new Set((await prisma.wallet_recharge_plans.findMany()).map((p) => p.name));
    const toCreate = planSeeds.filter((p) => !existingNames.has(p.name));
    if (toCreate.length > 0) {
      await prisma.wallet_recharge_plans.createMany({
        data: toCreate.map((p) => ({
          name: p.name,
          recharge_amount: p.amount,
          bonus_amount: p.bonus,
          bonus_type: 'PROMOTIONAL',
          talktime_value: p.amount + p.bonus,
          is_popular: p.popular,
          is_active: true,
          sort_order: p.order
        }))
      });
    }
  }
  const allPlans = await prisma.wallet_recharge_plans.findMany({ orderBy: { sort_order: 'asc' } });

  // Wallet Limits (ensure at least 10 clean records? No — wait: let's keep 10 rows with identical safe limits since getLimits uses findFirst())
  if ((await prisma.wallet_limits.count()) < 10) {
    const need = 10 - (await prisma.wallet_limits.count());
    await prisma.wallet_limits.createMany({
      data: Array.from({ length: need }, () => ({
        min_recharge_amount: 10,
        max_recharge_amount: 100000,
        max_wallet_balance: 200000,
        daily_debit_limit: 50000,
        consumption_priority: ['PROMOTIONAL', 'REFUND', 'REAL']
      }))
    });
  }

  // Wallet Transactions (350+) + Allocations + Balanced Ledger Entries
  const existingWTCount = await prisma.wallet_transactions.count();
  if (existingWTCount < 350) {
    const need = 350 - existingWTCount;
    const customerWallets = allWallets.slice(0, Math.min(100, allWallets.length));
    const txTypes = ['TOPUP', 'CHAT_DEBIT', 'CONSULTATION_DEBIT', 'CREDIT', 'BOOKING_REFUND', 'REFUND'];
    const txnRows: any[] = [];
    for (let i = 1; i <= need; i++) {
      const idx = existingWTCount + i;
      const w = pick(customerWallets, idx);
      const tType = pick(txTypes, idx);
      const amt = tType === 'TOPUP' ? 500 : tType === 'CREDIT' ? 100 : tType === 'BOOKING_REFUND' ? 350 : 25 + (idx % 6) * 15;
      const balBefore = Number(w.balance ?? 1000);
      const isCredit = tType === 'TOPUP' || tType === 'CREDIT' || tType.includes('REFUND');
      const balAfter = Number(Math.max(0, isCredit ? balBefore + amt : balBefore - amt).toFixed(2));
      txnRows.push({
        wallet_id: w.wallet_id,
        transaction_type: tType,
        amount: amt,
        reference_no: tType === 'CHAT_DEBIT' ? `CHAT_SESS_${idx}` : tType === 'CONSULTATION_DEBIT' ? `CONS_SESS_${idx}` : `REF_TXN_${idx}`,
        remarks:
          tType === 'TOPUP'
            ? `Wallet recharge of ₹${amt} via Razorpay`
            : tType === 'CHAT_DEBIT'
              ? `Astrology chat consultation charge`
              : tType === 'CONSULTATION_DEBIT'
                ? `Voice/Video consultation settlement`
                : tType === 'BOOKING_REFUND'
                  ? `Instant wallet refund for cancelled pooja booking`
                  : `Promotional bonus credit`,
        status: 'SUCCESS',
        currency: 'INR',
        reference_type: tType === 'TOPUP' ? 'PAYMENT_GATEWAY' : tType === 'BOOKING_REFUND' ? 'BOOKING_REFUND' : 'CONSULTATION',
        reference_id: `SEED_REF_${idx}`,
        idempotency_key: `seed_wt_${idx}`,
        balance_before: balBefore,
        balance_after: balAfter,
        created_on: new Date(Date.now() - (idx % 60) * 86400000)
      });
    }
    await prisma.wallet_transactions.createMany({ data: txnRows });
  }

  const recentTxns = await prisma.wallet_transactions.findMany({ orderBy: { wallet_transaction_id: 'desc' }, take: 360 });
  if ((await prisma.wallet_transaction_allocations.count()) < 300) {
    await prisma.wallet_transaction_allocations.createMany({
      data: recentTxns.slice(0, 320).map((t) => ({
        wallet_transaction_id: t.wallet_transaction_id,
        account_type: t.transaction_type === 'CREDIT' ? 'PROMOTIONAL' : t.transaction_type.includes('REFUND') ? 'REFUND' : 'REAL',
        amount: t.amount
      }))
    });
  }

  if ((await prisma.wallet_ledger_entries.count()) < 500) {
    const ledgerRows: any[] = [];
    for (const t of recentTxns.slice(0, 280)) {
      const jId = `JRN_SEED_${t.wallet_transaction_id}`;
      ledgerRows.push(
        {
          wallet_id: t.wallet_id,
          wallet_transaction_id: t.wallet_transaction_id,
          journal_id: jId,
          account_code: t.transaction_type === 'TOPUP' ? 'GATEWAY_CLEARING' : 'CUSTOMER_REAL_WALLET',
          entry_type: 'DEBIT',
          amount: t.amount,
          currency: 'INR',
          narration: `Seeded debit entry for txn ${t.wallet_transaction_id}`
        },
        {
          wallet_id: t.wallet_id,
          wallet_transaction_id: t.wallet_transaction_id,
          journal_id: jId,
          account_code: t.transaction_type === 'TOPUP' ? 'CUSTOMER_REAL_WALLET' : 'ASTROLOGER_PAYABLE',
          entry_type: 'CREDIT',
          amount: t.amount,
          currency: 'INR',
          narration: `Seeded credit entry for txn ${t.wallet_transaction_id}`
        }
      );
    }
    await prisma.wallet_ledger_entries.createMany({ data: ledgerRows });
  }

  // Wallet Credit Lots (40+)
  if ((await prisma.wallet_credit_lots.count()) < 40) {
    await prisma.wallet_credit_lots.createMany({
      data: allWallets.slice(0, 40).map((w, idx) => ({
        wallet_id: w.wallet_id,
        account_type: idx % 3 === 0 ? 'REFUND' : 'PROMOTIONAL',
        lot_reference: `LOT_SEED_${w.wallet_id}_${idx}`,
        initial_amount: 100,
        remaining_amount: 50 + (idx % 5) * 10,
        campaign_id: idx % 2 === 0 ? 'FESTIVAL_BONUS_2026' : 'WELCOME_PACK',
        expires_at: new Date(Date.now() + (30 + idx) * 86400000),
        status: 'ACTIVE'
      }))
    });
  }

  // Wallet Holds (30+)
  if ((await prisma.wallet_holds.count()) < 30) {
    const need = 30 - (await prisma.wallet_holds.count());
    await prisma.wallet_holds.createMany({
      data: Array.from({ length: need }, (_, idx) => {
        const w = pick(allWallets, idx);
        return {
          wallet_id: w.wallet_id,
          hold_reference: `SEED_HOLD_${Date.now()}_${idx}`,
          consultation_id: `seed_sess_${idx + 1}`,
          amount: 100,
          captured_amount: idx % 2 === 0 ? 75 : 0,
          released_amount: idx % 2 === 0 ? 25 : 100,
          status: idx % 2 === 0 ? 'CAPTURED' : 'RELEASED',
          reason: 'Consultation reservation hold',
          expires_at: new Date(Date.now() + 3600000)
        };
      }),
      skipDuplicates: true
    });
  }

  // Wallet Idempotency Records (30+), Wallet Adjustments (20+), Wallet Refund Requests (20+)
  if ((await prisma.wallet_idempotency_records.count()) < 30) {
    await prisma.wallet_idempotency_records.createMany({
      data: allCustomers.slice(0, 30).map((c, idx) => ({
        user_id: c.user_id,
        idempotency_key: `seed_idem_key_${idx + 1}`,
        operation_type: idx % 2 === 0 ? 'CREDIT' : 'DEBIT',
        status: 'SUCCEEDED',
        wallet_transaction_id: recentTxns[idx]?.wallet_transaction_id ?? null,
        response_json: { ok: true, seeded: true }
      })),
      skipDuplicates: true
    });
  }
  if ((await prisma.wallet_adjustments.count()) < 20) {
    await prisma.wallet_adjustments.createMany({
      data: allWallets.slice(0, 20).map((w, idx) => ({
        wallet_id: w.wallet_id,
        admin_user_id: primaryAdminUserId,
        amount: 50 + (idx % 5) * 25,
        account_type: idx % 2 === 0 ? 'PROMOTIONAL' : 'REAL',
        adjustment_type: 'CREDIT',
        reason: 'Goodwill loyalty bonus adjustment',
        reference_no: `ADJ_SEED_${idx + 1}`,
        approved_by: primaryAdminUserId
      }))
    });
  }
  if ((await prisma.wallet_refund_requests.count()) < 20) {
    await prisma.wallet_refund_requests.createMany({
      data: allWallets.slice(0, 20).map((w, idx) => ({
        wallet_id: w.wallet_id,
        user_id: w.user_id,
        transaction_id: recentTxns[idx]?.wallet_transaction_id ?? null,
        amount: 100 + (idx % 4) * 50,
        reason: 'Network disconnect during audio consultation session',
        status: idx % 3 === 0 ? 'REQUESTED' : idx % 3 === 1 ? 'COMPLETED' : 'UNDER_REVIEW',
        admin_remarks: idx % 3 === 1 ? 'Verified call drop logs and credited refund account' : null,
        approved_by: idx % 3 === 1 ? primaryAdminUserId : null
      }))
    });
  }

  // Payment Orders (260+), Payment Transactions (260+), Payment Webhook Events (20+)
  const existingPayOrders = await prisma.payment_orders.count();
  if (existingPayOrders < 260) {
    const need = 260 - existingPayOrders;
    await prisma.payment_orders.createMany({
      data: Array.from({ length: need }, (_, i) => {
        const idx = existingPayOrders + i + 1;
        const w = pick(allWallets, idx);
        const plan = pick(allPlans, idx);
        return {
          order_id: `SEED_ORDER_2026_${String(idx).padStart(5, '0')}`,
          user_id: w.user_id,
          wallet_id: w.wallet_id,
          plan_id: plan.plan_id,
          amount: plan.recharge_amount,
          currency: 'INR',
          bonus_amount: plan.bonus_amount,
          payment_gateway: idx % 3 === 0 ? 'PAYTM' : idx % 3 === 1 ? 'CASHFREE' : 'RAZORPAY',
          gateway_order_id: `gw_seed_ord_${idx}`,
          status: idx % 10 === 0 ? 'CREATED' : 'SUCCESS',
          notes: { purpose: 'Wallet Recharge', seeded: true }
        };
      }),
      skipDuplicates: true
    });
  }
  const existingPayTxns = await prisma.payment_transactions.count();
  if (existingPayTxns < 260) {
    const need = 260 - existingPayTxns;
    await prisma.payment_transactions.createMany({
      data: Array.from({ length: need }, (_, i) => {
        const idx = existingPayTxns + i + 1;
        const c = pick(allCustomers, idx);
        return {
          user_id: c.user_id,
          gateway_order_id: `SEED_ORDER_2026_${String(idx).padStart(5, '0')}`,
          gateway_payment_id: `pay_seed_${String(idx).padStart(6, '0')}`,
          amount: 200 + (idx % 10) * 150,
          payment_status: 'SUCCESS',
          payment_method: idx % 3 === 0 ? 'UPI' : idx % 3 === 1 ? 'CARD' : 'NETBANKING'
        };
      })
    });
  }
  const allPayTxns = await prisma.payment_transactions.findMany({ take: 50, orderBy: { payment_transaction_id: 'desc' } });

  if ((await prisma.payment_webhook_events.count()) < 20) {
    const need = 20 - (await prisma.payment_webhook_events.count());
    await prisma.payment_webhook_events.createMany({
      data: Array.from({ length: need }, (_, idx) => ({
        provider: idx % 2 === 0 ? 'razorpay' : 'cashfree',
        event_id: `wh_seed_evt_${Date.now()}_${idx}`,
        event_type: idx % 3 === 0 ? 'refund.processed' : 'payment.captured',
        payload: { event: 'payment.captured', amount: 50000, seeded: true },
        status: 'PROCESSED'
      })),
      skipDuplicates: true
    });
  }
  console.log('✅ Wallet & Payment tables seeded.');

  // =========================================================================
  // 7. REFUND CONFIGURATIONS (1 active + 10 historical), HISTORY (15+), BOOKING REFUNDS (25+), AUDIT LOGS (35+)
  // =========================================================================
  const existingConfigs = await prisma.refund_configurations.findMany({ orderBy: { updated_at: 'desc' } });
  let activeConfigId = existingConfigs.find((c) => c.is_active)?.id;
  if (!activeConfigId) {
    const created = await prisma.refund_configurations.create({
      data: {
        bank_refund_enabled: true,
        bank_minimum_amount: 100,
        bank_maximum_amount: 10000,
        bank_processing_mode: 'GATEWAY_ORIGINAL_SOURCE',
        bank_processing_days: 5,
        wallet_refund_enabled: true,
        wallet_minimum_amount: 10,
        wallet_maximum_amount: 20000,
        wallet_processing_mode: 'INSTANT_WALLET_CREDIT',
        bank_maximum_policy: 'ADMIN_REVIEW',
        wallet_maximum_policy: 'ADMIN_REVIEW',
        currency: 'INR',
        is_active: true,
        updated_by: primaryAdminUserId
      }
    });
    activeConfigId = created.id;
  }
  // Add 10 inactive historical snapshots so refund_configurations has 11 rows while ONLY 1 row has is_active = true!
  if ((await prisma.refund_configurations.count()) < 11) {
    const need = 11 - (await prisma.refund_configurations.count());
    await prisma.refund_configurations.createMany({
      data: Array.from({ length: need }, (_, idx) => ({
        bank_refund_enabled: true,
        bank_minimum_amount: 100 + idx * 10,
        bank_maximum_amount: 10000 + idx * 1000,
        bank_processing_mode: 'GATEWAY_ORIGINAL_SOURCE',
        bank_processing_days: 5,
        wallet_refund_enabled: true,
        wallet_minimum_amount: 10,
        wallet_maximum_amount: 20000 + idx * 1000,
        wallet_processing_mode: 'INSTANT_WALLET_CREDIT',
        bank_maximum_policy: 'ADMIN_REVIEW',
        wallet_maximum_policy: 'ADMIN_REVIEW',
        currency: 'INR',
        is_active: false,
        updated_by: primaryAdminUserId
      }))
    });
  }
  if ((await prisma.refund_configuration_history.count()) < 15) {
    const need = 15 - (await prisma.refund_configuration_history.count());
    await prisma.refund_configuration_history.createMany({
      data: Array.from({ length: need }, (_, idx) => ({
        configuration_id: activeConfigId!,
        previous_configuration: { bankMin: 100, bankMax: 10000, walletMin: 10, walletMax: 20000 },
        new_configuration: { bankMin: 100, bankMax: 10000 + idx * 500, walletMin: 10, walletMax: 20000 },
        changed_by: primaryAdminUserId,
        remarks: `Periodic policy review revision #${idx + 1}`
      }))
    });
  }
  if ((await prisma.booking_refund_requests.count()) < 25) {
    const need = 25 - (await prisma.booking_refund_requests.count());
    const refundRows: any[] = [];
    for (let i = 0; i < need; i++) {
      const booking = pick(allBookings, i);
      const payTxn = pick(allPayTxns, i);
      const method = i % 2 === 0 ? RefundMethod.WALLET : RefundMethod.BANK_ACCOUNT;
      const status =
        i % 5 === 0
          ? RefundStatus.PENDING
          : i % 5 === 1
            ? RefundStatus.PROCESSING
            : i % 5 === 2
              ? RefundStatus.PARTIALLY_SUCCESS
              : i % 5 === 3
                ? RefundStatus.FAILED
                : RefundStatus.SUCCESS;
      const eligible = 1000 + (i % 5) * 250;
      const processed = status === RefundStatus.SUCCESS ? eligible : status === RefundStatus.PARTIALLY_SUCCESS ? 500 : 0;
      const remaining = eligible - processed;
      refundRows.push({
        customer_id: booking.user_id,
        booking_id: booking.booking_id,
        booking_type: 'POOJA_BOOKING',
        payment_id: payTxn?.gateway_payment_id || `PAY_${booking.booking_number}`,
        payment_transaction_id: payTxn?.payment_transaction_id ?? null,
        refund_method: method,
        requested_amount: eligible,
        eligible_refund_amount: eligible,
        processed_amount: processed,
        remaining_amount: remaining,
        currency: 'INR',
        status,
        refund_reason: 'Customer requested cancellation prior to slot cutoff',
        calculation_snapshot: { paidAmount: eligible, cancellationFee: 0, eligibleRefundAmount: eligible },
        payment_gateway_refund_id: method === RefundMethod.BANK_ACCOUNT ? `rfnd_gw_seed_${i + 1}` : null,
        wallet_transaction_id: method === RefundMethod.WALLET && recentTxns[i] ? recentTxns[i].wallet_transaction_id : null,
        approved_by: status === RefundStatus.SUCCESS ? primaryAdminUserId : null,
        approved_at: status === RefundStatus.SUCCESS ? new Date() : null,
        processed_at: processed > 0 ? new Date() : null,
        failure_reason: status === RefundStatus.FAILED ? 'Gateway timeout - eligible for retry' : null,
        idempotency_key: `seed_brr_${Date.now()}_${i}`
      });
    }
    await prisma.booking_refund_requests.createMany({ data: refundRows, skipDuplicates: true });
  }
  const allBookingRefunds = await prisma.booking_refund_requests.findMany({ take: 40 });
  if ((await prisma.refund_audit_logs.count()) < 35) {
    await prisma.refund_audit_logs.createMany({
      data: allBookingRefunds.map((r) => ({
        refund_request_id: r.id,
        previous_status: RefundStatus.PENDING,
        new_status: r.status,
        action: r.status === RefundStatus.SUCCESS ? 'REFUND_COMPLETED' : 'STATUS_UPDATED',
        actor_user_id: primaryAdminUserId,
        actor_role: 'SYSTEM',
        amount: r.eligible_refund_amount,
        reference_id: r.payment_gateway_refund_id || r.id,
        remarks: `Audit record for refund ${r.id}`
      }))
    });
  }
  console.log('✅ Refund configurations, requests & audit logs seeded.');

  // =========================================================================
  // 8. CHAT SESSIONS (260+), MESSAGES (520+), BILLING ENTRIES, EVENTS, ATTACHMENTS, OUTBOX, CONSULTATIONS
  // =========================================================================
  const existingChatCount = await prisma.chat_sessions.count();
  if (existingChatCount < 260) {
    const need = 260 - existingChatCount;
    await prisma.chat_sessions.createMany({
      data: Array.from({ length: need }, (_, i) => {
        const idx = existingChatCount + i + 1;
        const cust = pick(allCustomers, idx);
        const astro = pick(allAstrologers, idx);
        const rate = Number(astro.chat_rate ?? 20) || 20;
        const mins = 3 + (idx % 12);
        const gross = Number((rate * mins).toFixed(2));
        const comm = Number((gross * 0.2).toFixed(2));
        return {
          customer_user_id: cust.user_id,
          astrologer_id: astro.astrologer_id,
          status: idx % 15 === 0 ? 'EXPIRED' : 'ENDED',
          billing_status: idx % 15 === 0 ? 'NOT_STARTED' : 'COMPLETED',
          rate_per_minute: rate,
          base_rate_per_minute: rate,
          offer_rate_per_minute: null,
          currency: 'INR',
          commission_percentage: 20,
          requested_at: new Date(Date.now() - (idx % 45) * 86400000),
          expires_at: new Date(Date.now() - (idx % 45) * 86400000 + 180000),
          accepted_at: new Date(Date.now() - (idx % 45) * 86400000 + 15000),
          billing_started_at: new Date(Date.now() - (idx % 45) * 86400000 + 20000),
          ended_at: new Date(Date.now() - (idx % 45) * 86400000 + (mins * 60 + 20) * 1000),
          ended_by_user_id: cust.user_id,
          end_reason: 'CUSTOMER_ENDED',
          billable_minutes: mins,
          gross_amount: gross,
          platform_commission: comm,
          astrologer_earning: Number((gross - comm).toFixed(2)),
          last_billed_minute: mins
        };
      })
    });
  }
  const allChatSessions = await prisma.chat_sessions.findMany({ orderBy: { created_at: 'desc' }, take: 270 });

  if ((await prisma.chat_attachments.count()) < 20) {
    await prisma.chat_attachments.createMany({
      data: allChatSessions.slice(0, 20).map((s, idx) => ({
        chat_session_id: s.chat_session_id,
        uploaded_by_user_id: s.customer_user_id,
        storage_provider: 'LOCAL',
        storage_key: `uploads/chat/kundli_chart_${idx + 1}.png`,
        original_filename: `janam_kundli_${idx + 1}.png`,
        mime_type: 'image/png',
        file_size_bytes: BigInt(125000 + idx * 2048),
        media_type: 'IMAGE',
        scan_status: 'CLEAN'
      }))
    });
  }

  if ((await prisma.chat_messages.count()) < 500) {
    const msgRows: any[] = [];
    for (let i = 0; i < allChatSessions.length; i++) {
      const s = allChatSessions[i];
      msgRows.push(
        {
          chat_session_id: s.chat_session_id,
          sender_user_id: s.customer_user_id,
          message_type: 'TEXT',
          message_text: 'Namaste Guruji, please check my career and marriage prospects for the coming year.',
          is_read: true
        },
        {
          chat_session_id: s.chat_session_id,
          sender_user_id: allAstrologers[i % allAstrologers.length].user_id,
          message_type: 'TEXT',
          message_text: 'Namaste! According to your Lagna and Jupiter transit, a very favorable period begins next quarter.',
          is_read: true
        }
      );
    }
    await prisma.chat_messages.createMany({ data: msgRows });
  }

  if ((await prisma.chat_billing_entries.count()) < 260) {
    const chatTxns = await prisma.wallet_transactions.findMany({
      where: { transaction_type: 'CHAT_DEBIT' },
      take: 260
    });
    await prisma.chat_billing_entries.createMany({
      data: allChatSessions.slice(0, 260).map((s, idx) => ({
        chat_session_id: s.chat_session_id,
        minute_number: 1,
        amount: s.rate_per_minute,
        wallet_transaction_id: chatTxns[idx % Math.max(1, chatTxns.length)]?.wallet_transaction_id ?? null,
        status: 'CHARGED',
        idempotency_key: `seed_cbe_${s.chat_session_id}_m1`
      })),
      skipDuplicates: true
    });
  }

  if ((await prisma.chat_session_events.count()) < 260) {
    await prisma.chat_session_events.createMany({
      data: allChatSessions.slice(0, 260).map((s) => ({
        chat_session_id: s.chat_session_id,
        actor_user_id: s.customer_user_id,
        event_type: 'SESSION_ENDED',
        payload: { billableMinutes: s.billable_minutes, grossAmount: Number(s.gross_amount) }
      }))
    });
  }

  if ((await prisma.chat_outbox_events.count()) < 20) {
    await prisma.chat_outbox_events.createMany({
      data: allChatSessions.slice(0, 20).map((s) => ({
        aggregate_type: 'CHAT_SESSION',
        aggregate_id: s.chat_session_id,
        event_type: 'chat.session.ended',
        payload: { chatSessionId: s.chat_session_id, status: s.status },
        status: 'PUBLISHED',
        attempt_count: 1,
        published_at: new Date()
      }))
    });
  }

  // Consultation Billing Sessions (260+) & Entries (260+) & user_consultation_sessions_detail (260+)
  const existingCBCount = await prisma.consultation_billing_sessions.count();
  if (existingCBCount < 260) {
    const need = 260 - existingCBCount;
    const cbRows = Array.from({ length: need }, (_, i) => {
      const idx = existingCBCount + i + 1;
      const cust = pick(allCustomers, idx);
      const astro = pick(allAstrologers, idx);
      const rate = Number(astro.chat_rate ?? 20) || 20;
      const mins = 4 + (idx % 10);
      const total = Number((rate * mins).toFixed(2));
      return {
        session_id: `SEED_CONS_BILL_${String(idx).padStart(5, '0')}`,
        consultation_type: idx % 3 === 0 ? 'VIDEO' : idx % 3 === 1 ? 'CALL' : 'CHAT',
        customer_user_id: cust.user_id,
        astrologer_id: astro.astrologer_id,
        rate_per_minute: rate,
        base_rate_per_minute: rate,
        status: 'COMPLETED',
        billing_started_at: new Date(Date.now() - (idx % 30) * 86400000),
        ended_at: new Date(Date.now() - (idx % 30) * 86400000 + mins * 60000),
        billable_seconds: mins * 60,
        billable_minutes: mins,
        total_charge: total,
        platform_commission: Number((total * 0.2).toFixed(2)),
        astrologer_earning: Number((total * 0.8).toFixed(2))
      };
    });
    await prisma.consultation_billing_sessions.createMany({ data: cbRows, skipDuplicates: true });
  }
  const allCBSessions = await prisma.consultation_billing_sessions.findMany({ take: 265 });
  if ((await prisma.consultation_billing_entries.count()) < 260) {
    await prisma.consultation_billing_entries.createMany({
      data: allCBSessions.slice(0, 260).map((s) => ({
        session_id: s.session_id,
        interval_index: 1,
        interval_start_seconds: 0,
        interval_end_seconds: s.billable_seconds || 300,
        amount: s.total_charge || 100,
        status: 'CHARGED'
      }))
    });
  }
  if ((await prisma.user_consultation_sessions_detail.count()) < 260) {
    const need = 260 - (await prisma.user_consultation_sessions_detail.count());
    await prisma.user_consultation_sessions_detail.createMany({
      data: Array.from({ length: need }, (_, i) => {
        const cust = pick(allCustomers, i);
        const astro = pick(allAstrologers, i);
        const cType = pick(allConsultationTypes, i);
        const mins = 5 + (i % 15);
        const rate = Number(astro.chat_rate ?? 20) || 20;
        return {
          consultation_id: cType.consultation_id,
          user_id: cust.user_id,
          astrologer_id: astro.astrologer_id,
          start_time: new Date(Date.now() - (i % 40) * 86400000),
          end_time: new Date(Date.now() - (i % 40) * 86400000 + mins * 60000),
          total_minutes: mins,
          rate_per_minute: rate,
          total_amount: Number((mins * rate).toFixed(2)),
          session_status: 'COMPLETED'
        };
      })
    });
  }
  console.log('✅ Chat & Consultation Billing tables seeded.');

  // =========================================================================
  // 9. ALL REMAINING SECONDARY TABLES (Ensure 15-40+ records in every single table!)
  // =========================================================================

  // Appointments (30+)
  if ((await prisma.appointments.count()) < 30) {
    await prisma.appointments.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        user_id: pick(allCustomers, i).user_id,
        astrologer_id: pick(allAstrologers, i).astrologer_id,
        appointment_date: new Date(Date.now() + (i + 1) * 86400000),
        status: i % 3 === 0 ? 'CONFIRMED' : i % 3 === 1 ? 'COMPLETED' : 'SCHEDULED',
        remarks: 'Scheduled Kundli & career guidance consultation'
      }))
    });
  }

  // Broadcasts (20+) & Broadcast Participants (35+)
  if ((await prisma.broadcasts.count()) < 20) {
    await prisma.broadcasts.createMany({
      data: allAstrologers.slice(0, 20).map((a, idx) => ({
        astrologer_id: a.astrologer_id,
        title: `Live Vedic Q&A: ${pick(TRADITIONS, idx)} Insights`,
        description: `Join ${a.display_name} live for free Q&A on planetary transits and auspicious remedies.`,
        rtc_channel_id: `rtc_live_channel_${idx + 1}`,
        start_time: new Date(Date.now() + (idx % 5) * 3600000),
        end_time: new Date(Date.now() + ((idx % 5) + 1) * 3600000),
        status: idx < 5 ? 'LIVE' : 'SCHEDULED'
      }))
    });
  }
  const allBroadcasts = await prisma.broadcasts.findMany();
  if ((await prisma.broadcast_participants.count()) < 35) {
    await prisma.broadcast_participants.createMany({
      data: Array.from({ length: 35 }, (_, i) => ({
        broadcast_id: pick(allBroadcasts, i).broadcast_id,
        user_id: pick(allCustomers, i).user_id
      }))
    });
  }

  // Coupons (15+)
  const couponCodes = [
    'WELCOME50', 'SHUBH100', 'DIWALI20', 'KASHI15', 'FIRSTCHAT',
    'POOJA101', 'NAVRATRI25', 'RUDRA10', 'GRAHA50', 'JYOTISH20',
    'SANKALP150', 'BLESSING10', 'FESTIVE200', 'VIP25', 'DEVOTEE75'
  ];
  await prisma.coupons.createMany({
    data: couponCodes.map((code, idx) => ({
      coupon_code: code,
      discount_type: idx % 2 === 0 ? 'FLAT' : 'PERCENT',
      discount_value: idx % 2 === 0 ? 50 + (idx % 4) * 50 : 10 + (idx % 3) * 5,
      expiry_date: new Date(Date.now() + 180 * 86400000),
      is_active: true
    })),
    skipDuplicates: true
  });

  // Customer Preferences (50+), Follows (50+), Favorites (50+), Recent Astrologers (50+), Kundli Profiles (40+), Referrals (25+)
  const zodiacs = ['ARIES', 'TAURUS', 'GEMINI', 'CANCER', 'LEO', 'VIRGO', 'LIBRA', 'SCORPIO', 'SAGITTARIUS', 'CAPRICORN', 'AQUARIUS', 'PISCES'];
  await prisma.customer_preferences.createMany({
    data: allCustomers.slice(0, 60).map((c, idx) => ({
      user_id: c.user_id,
      language: idx % 2 === 0 ? 'hi' : 'en',
      preferred_astrologer_language: idx % 2 === 0 ? 'hi' : 'en',
      daily_horoscope_enabled: true,
      panchang_enabled: true,
      festival_alerts_enabled: true,
      preferred_zodiac_sign: pick(zodiacs, idx),
      push_enabled: true,
      whatsapp_enabled: idx % 2 === 0,
      sms_enabled: true,
      email_enabled: true
    })),
    skipDuplicates: true
  });

  await prisma.customer_astrologer_follows.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({
      user_id: pick(allCustomers, i).user_id,
      astrologer_id: pick(allAstrologers, i).astrologer_id,
      is_active: true
    })),
    skipDuplicates: true
  });

  await prisma.favorite_astrologers.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({
      user_id: pick(allCustomers, i).user_id,
      astrologer_id: pick(allAstrologers, i + 2).astrologer_id
    })),
    skipDuplicates: true
  });

  await prisma.customer_recent_astrologers.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({
      user_id: pick(allCustomers, i).user_id,
      astrologer_id: pick(allAstrologers, i + 1).astrologer_id,
      interaction_type: i % 2 === 0 ? 'CHAT' : 'VIEW',
      last_interacted_at: new Date(Date.now() - i * 3600000)
    })),
    skipDuplicates: true
  });

  if ((await prisma.kundli_profiles.count()) < 40) {
    await prisma.kundli_profiles.createMany({
      data: allCustomers.slice(0, 40).map((c, idx) => {
        const loc = pick(CITIES, idx);
        return {
          user_id: c.user_id,
          person_name: c.users_customer_details_user_idTousers.full_name || `Devotee ${idx + 1}`,
          gender: c.gender || 'MALE',
          date_of_birth: c.date_of_birth || new Date(1993, 6, 12),
          place_of_birth: `${loc.city}, ${loc.state}`,
          latitude: loc.lat,
          longitude: loc.lng,
          relationship: idx % 3 === 0 ? 'SELF' : idx % 3 === 1 ? 'SPOUSE' : 'CHILD',
          birth_time_accuracy: 'EXACT',
          timezone: 'Asia/Kolkata',
          is_default: idx % 3 === 0,
          is_active: true,
          birth_place: { city: loc.city, state: loc.state, country: 'India', lat: loc.lat, lng: loc.lng }
        };
      })
    });
  }

  if ((await prisma.referrals.count()) < 25) {
    const existingReferred = new Set((await prisma.referrals.findMany({ select: { referred_user_id: true } })).map((r) => r.referred_user_id.toString()));
    const refRows: any[] = [];
    for (let i = 1; i < allCustomers.length && refRows.length < 25; i++) {
      const referred = allCustomers[i].user_id;
      const referrer = allCustomers[0].user_id;
      if (referred !== referrer && !existingReferred.has(referred.toString())) {
        refRows.push({ referrer_user_id: referrer, referred_user_id: referred, referral_bonus: 50 });
      }
    }
    if (refRows.length > 0) await prisma.referrals.createMany({ data: refRows, skipDuplicates: true });
  }

  // Document Master (15), Service Checklist Master (15), Mapping (20), Service Requests (20), Checklists (20), Astrologer Services (40)
  if ((await prisma.document_master.count()) < 15) {
    const need = 15 - (await prisma.document_master.count());
    await prisma.document_master.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        document_name: `Vedic Verification Document Type #${i + 6}`,
        status: 1,
        created_by: primaryAdminUserId
      }))
    });
  }
  const allDocsMaster = await prisma.document_master.findMany();

  if ((await prisma.service_checklist_master.count()) < 15) {
    const need = 15 - (await prisma.service_checklist_master.count());
    await prisma.service_checklist_master.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        checklist_name: `Service Onboarding Check #${i + 6}`,
        is_document_required: 1,
        document_master_id: pick(allDocsMaster, i).document_master_id,
        status: 1,
        created_by: primaryAdminUserId
      }))
    });
  }
  const allChecklists = await prisma.service_checklist_master.findMany();

  if ((await prisma.services_checklist_mapping_master.count()) < 20) {
    const need = 20 - (await prisma.services_checklist_mapping_master.count());
    await prisma.services_checklist_mapping_master.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        service_master_id: pick(allServices, i).service_master_id,
        service_checklist_master_id: pick(allChecklists, i).service_checklist_master_id,
        status: 1,
        created_by: primaryAdminUserId
      }))
    });
  }

  // DMS Basepath (12), Category (12), Items (20)
  if ((await prisma.tbl_dms_basepath.count()) < 12) {
    const need = 12 - (await prisma.tbl_dms_basepath.count());
    await prisma.tbl_dms_basepath.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        dms_base_path: `https://cdn.dharmadarshan.in/dms/bucket_${i + 1}`,
        folder_name: `module_${i + 1}`,
        application: 'FAITHTECH_API',
        active: 1
      }))
    });
  }
  const allDmsBase = await prisma.tbl_dms_basepath.findMany();

  if ((await prisma.tbl_dms_category.count()) < 12) {
    const need = 12 - (await prisma.tbl_dms_category.count());
    await prisma.tbl_dms_category.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        category: `DMS Category ${i + 6}`,
        category_code: `DMS_CAT_${i + 6}`,
        folder_name: `cat_${i + 6}`,
        module: 'ASTROLOGER',
        is_generic: 1,
        active: 1,
        created_by: primaryAdminUserId
      }))
    });
  }
  const allDmsCats = await prisma.tbl_dms_category.findMany();

  if ((await prisma.tbl_dms_items.count()) < 20) {
    const need = 20 - (await prisma.tbl_dms_items.count());
    await prisma.tbl_dms_items.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        year: '2026',
        month: (i % 12) + 1,
        category_id: pick(allDmsCats, i).dms_category_id,
        basepath_id: pick(allDmsBase, i).dms_basepath_id,
        active: 1,
        file_path: `/2026/docs/sample_doc_${i + 6}.pdf`,
        remarks: 'Verified onboarding asset',
        location: 'IN-NORTH',
        filename: `sample_doc_${i + 6}.pdf`,
        created_by: primaryAdminUserId
      }))
    });
  }
  const allDmsItems = await prisma.tbl_dms_items.findMany();

  if ((await prisma.astrologer_service_request_master.count()) < 20) {
    const need = 20 - (await prisma.astrologer_service_request_master.count());
    await prisma.astrologer_service_request_master.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        service_master_id: pick(allServices, i).service_master_id,
        request_status: i % 2 === 0 ? 'APPROVED' : 'PENDING',
        created_by: pick(allAstrologers, i).user_id
      }))
    });
  }
  const allSvcReqs = await prisma.astrologer_service_request_master.findMany();

  if ((await prisma.astrologer_service_request_checklist.count()) < 20) {
    const need = 20 - (await prisma.astrologer_service_request_checklist.count());
    await prisma.astrologer_service_request_checklist.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        astrologer_service_request_master_id: pick(allSvcReqs, i).astrologer_service_request_master_id,
        service_master_id: pick(allServices, i).service_master_id,
        service_checklist_master_id: pick(allChecklists, i).service_checklist_master_id,
        dms_items_id: pick(allDmsItems, i).dms_items_id
      }))
    });
  }

  if ((await prisma.astrologer_services.count()) < 40) {
    const need = 40 - (await prisma.astrologer_services.count());
    await prisma.astrologer_services.createMany({
      data: Array.from({ length: need }, (_, i) => ({
        astrologer_service_request_master_id: pick(allSvcReqs, i).astrologer_service_request_master_id,
        service_master_id: pick(allServices, i % 3).service_master_id,
        astrologer_id: pick(allAstrologers, i).astrologer_id,
        status: 1,
        is_kyc_completed: 1,
        created_by: primaryAdminUserId
      }))
    });
  }

  // Support Tickets (20+) & Messages (40+)
  if ((await prisma.support_tickets.count()) < 20) {
    const existingTickets = await prisma.support_tickets.count();
    const need = 20 - existingTickets;
    await prisma.support_tickets.createMany({
      data: Array.from({ length: need }, (_, i) => {
        const idx = existingTickets + i + 1;
        return {
          ticket_number: `DD-TKT-${String(1000 + idx)}`,
          user_id: pick(allCustomers, idx).user_id,
          category: idx % 3 === 0 ? 'WALLET' : idx % 3 === 1 ? 'POOJA_BOOKING' : 'CONSULTATION',
          subject: idx % 3 === 0 ? 'Wallet recharge bonus inquiry' : 'Pooja live stream link assistance',
          description: 'Requesting quick assistance regarding my recent booking and wallet statement.',
          status: idx % 2 === 0 ? 'OPEN' : 'RESOLVED',
          priority: idx % 4 === 0 ? 'HIGH' : 'MEDIUM'
        };
      }),
      skipDuplicates: true
    });
  }
  const allTickets = await prisma.support_tickets.findMany();
  if ((await prisma.support_ticket_messages.count()) < 40) {
    const msgRows: any[] = [];
    for (const t of allTickets) {
      msgRows.push(
        { ticket_id: t.id, sender_type: 'CUSTOMER', sender_id: t.user_id, message: 'Hello team, could you please share an update on this ticket?', is_internal: false },
        { ticket_id: t.id, sender_type: 'ADMIN', sender_id: primaryAdminUserId, message: 'Namaste! We have reviewed your account and resolved the query.', is_internal: false }
      );
    }
    await prisma.support_ticket_messages.createMany({ data: msgRows });
  }

  // Account Deletion Requests (15), User Consents (30+), Devices (30+), Login History (30+), OTPs (20+), Refresh Tokens (20+)
  if ((await prisma.account_deletion_requests.count()) < 15) {
    const need = 15 - (await prisma.account_deletion_requests.count());
    await prisma.account_deletion_requests.createMany({
      data: allCustomers.slice(40, 40 + need).map((c, i) => ({
        user_id: c.user_id,
        status: i % 2 === 0 ? 'CANCELLED' : 'PENDING',
        reason: 'Testing account privacy lifecycle',
        scheduled_purge_at: new Date(Date.now() + 30 * 86400000)
      }))
    });
  }
  if ((await prisma.user_consents.count()) < 30) {
    await prisma.user_consents.createMany({
      data: allCustomers.slice(0, 30).map((c) => ({
        user_id: c.user_id,
        consent_type: 'TERMS_AND_PRIVACY',
        document_version: '2.0',
        is_granted: true,
        channel: 'MOBILE_APP',
        ip_address: '103.21.244.10'
      }))
    });
  }
  if ((await prisma.user_devices.count()) < 30) {
    await prisma.user_devices.createMany({
      data: allCustomers.slice(0, 30).map((c, idx) => ({
        user_id: c.user_id,
        device_type: idx % 2 === 0 ? 'ANDROID' : 'IOS',
        device_token: `fcm_seed_token_${c.user_id}_${idx}`,
        app_version: '2.4.0',
        is_active: true
      }))
    });
  }
  if ((await prisma.user_login_history.count()) < 30) {
    await prisma.user_login_history.createMany({
      data: allCustomers.slice(0, 30).map((c, idx) => ({
        user_id: c.user_id,
        login_method: 'OTP',
        ip_address: `103.42.10.${10 + idx}`,
        device_name: idx % 2 === 0 ? 'OnePlus 12R' : 'iPhone 15 Pro'
      }))
    });
  }
  if ((await prisma.user_otps.count()) < 20) {
    await prisma.user_otps.createMany({
      data: allCustomers.slice(0, 20).map((c) => ({
        user_id: c.user_id,
        mobile_no: c.users_customer_details_user_idTousers.mobile_no,
        otp_code: '123456',
        purpose: 'LOGIN',
        expires_on: new Date(Date.now() + 600000),
        is_verified: true
      }))
    });
  }
  if ((await prisma.user_refresh_tokens.count()) < 20) {
    await prisma.user_refresh_tokens.createMany({
      data: allCustomers.slice(0, 20).map((c, idx) => ({
        user_id: c.user_id,
        refresh_token: sha256(`seed_refresh_token_${c.user_id}_${idx}`),
        expires_on: new Date(Date.now() + 30 * 86400000),
        revoked: false
      }))
    });
  }

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(2);
  console.log(`\n🎉 Comprehensive seeding completed cleanly in ${elapsedSec}s!`);
}

main()
  .catch((e) => {
    console.error('❌ Comprehensive seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

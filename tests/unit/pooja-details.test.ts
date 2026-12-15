jest.mock('../../src/config/database', () => ({
  prisma: {
    poojas: {
      findFirst: jest.fn()
    },
    pooja_bookings: {
      count: jest.fn()
    },
    astrologers: {
      findUnique: jest.fn(),
      findFirst: jest.fn()
    },
    pooja_common_steps: {
      findMany: jest.fn()
    },
    pooja_common_faqs: {
      findMany: jest.fn()
    }
  }
}));

jest.mock('../../src/common/utils/cache', () => ({
  appCache: {
    getOrSet: jest.fn((_key: string, _ttl: number, loader: () => Promise<unknown>) => loader())
  }
}));

jest.mock('../../src/modules/refunds/services/refund.service', () => ({
  refundService: {}
}));

jest.mock('../../src/modules/wallet/wallet.service', () => ({
  walletService: {}
}));

import { prisma } from '../../src/config/database';
import { poojaService } from '../../src/modules/poojas/pooja.service';

describe('PoojaService — getPoojaDetails & getPoojaProcess (Unit)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const mockPoojaRow = {
    pooja_id: '11111111-1111-1111-1111-111111111111',
    title: 'Rahu-Ketu Grahan Dosh Shanti Mahayagya',
    slug: 'rahu-ketu-grahan-dosh-shanti',
    tag: "Today's Special Ritual",
    banner_url: 'https://cdn.example.com/banner.jpg',
    image_url: 'https://cdn.example.com/image.jpg',
    rating: 4.9,
    total_reviews: 340,
    temple_location: 'Varanasi, Uttar Pradesh',
    temple_name: 'Shri Kashi Vishwanath Dham',
    is_scheduled: true,
    is_featured: true,
    live_streaming_available: true,
    total_participants: 1200,
    benefits: [
      'Removes planetary doshas and long-standing karmic obstacles',
      'Attracts prosperity, career stability, and household harmony'
    ],
    why_perform_items: null,
    included_items: null,
    gallery_images: [
      {
        url: 'https://images.unsplash.com/photo-1561361513-2d000a50f0dc?auto=format&fit=crop&w=800&q=80',
        title: 'Shri Kashi Vishwanath Dham Sanctum'
      }
    ],
    description: 'Experience the sacred Vedic power of Rahu-Ketu Shanti.',
    significance: 'Harmonizes planetary energies and removes karmic obstacles.',
    about_mandir: null,
    about_bhagwan: null,
    pooja_process: null,
    ritual_steps: ['Sankalp & Deep Prajwalan: Priest invokes Lord Ganesha.'],
    priests: {
      priest_id: 'priest-1',
      name: 'Acharya Devrat Sharma',
      qualification: 'Vedic Acharya',
      rating: 4.98,
      experience_years: 15,
      temple_affiliation: 'Kashi Vishwanath Temple, Varanasi'
    },
    pooja_packages: [
      {
        package_id: 'pkg-1',
        package_code: 'INDIVIDUAL',
        title: 'Individual Puja',
        description: 'Single devotee sankalp',
        price: 1100,
        discount_price: 951,
        duration_minutes: 45,
        max_devotees: 1,
        samagri_included: true,
        priest_level: 'SENIOR',
        delivery_mode: 'ONLINE'
      }
    ],
    pooja_slots: [],
    common_reviews: []
  };

  it('omits duplicate top-level sections while preserving gallery, whyPerformItems, aboutSection, participationSteps, and packages', async () => {
    (prisma.poojas.findFirst as jest.Mock).mockResolvedValueOnce(mockPoojaRow);
    (prisma.pooja_bookings.count as jest.Mock).mockResolvedValueOnce(12);
    (prisma.astrologers.findFirst as jest.Mock).mockResolvedValueOnce({ astrologer_id: BigInt(42) });

    const result = await poojaService.getPoojaDetails('rahu-ketu-grahan-dosh-shanti');

    // Removed duplicate / extracted top-level keys
    expect(result).not.toHaveProperty('benefits');
    expect(result).not.toHaveProperty('description');
    expect(result).not.toHaveProperty('significance');
    expect(result).not.toHaveProperty('poojaProcess');
    expect(result).not.toHaveProperty('addons');
    expect(result).not.toHaveProperty('faqs');
    expect(result).not.toHaveProperty('reviews');

    // Kept canonical fields & gallery
    expect(result.gallery).toEqual(mockPoojaRow.gallery_images);
    expect(result.whyPerformItems).toHaveLength(2);
    expect(result.aboutSection).toMatchObject({
      title: 'About - Puja, Mandir & Bhagwan',
      summary: mockPoojaRow.description,
      significance: mockPoojaRow.significance
    });
    expect(result.participationSteps.length).toBeGreaterThan(0);
    expect(result.packages).toHaveLength(1);
  });

  it('still serves poojaProcess cleanly via getPoojaProcess endpoint', async () => {
    (prisma.poojas.findFirst as jest.Mock).mockResolvedValueOnce(mockPoojaRow);

    const processResult = await poojaService.getPoojaProcess('rahu-ketu-grahan-dosh-shanti');

    expect(processResult.poojaId).toBe(mockPoojaRow.pooja_id);
    expect(processResult.title).toBe(mockPoojaRow.title);
    expect(processResult.poojaProcess).toHaveLength(1);
    expect(processResult.poojaProcess[0]).toMatchObject({
      stepNumber: 1,
      title: 'Sankalp & Deep Prajwalan',
      description: 'Priest invokes Lord Ganesha.'
    });
  });
});

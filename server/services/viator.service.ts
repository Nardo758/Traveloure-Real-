import { reportProviderResult, outcomeFromHttpStatus } from "./provider-health.service";
import { viatorPickupEnvelope, type ContentLogisticsEnvelope } from "@shared/content-logistics";

const VIATOR_API_KEY = process.env.VIATOR_API_KEY;
const VIATOR_BASE_URL = process.env.VIATOR_BASE_URL || 'https://api.sandbox.viator.com/partner';

export interface ViatorSearchParams {
  destination?: string;
  searchTerm?: string;
  startDate?: string;
  endDate?: string;
  currency?: string;
  count?: number;
  sortOrder?: 'TOP_SELLERS' | 'PRICE_LOW_TO_HIGH' | 'PRICE_HIGH_TO_LOW' | 'TRAVELER_RATING' | 'REVIEW_COUNT';
  filtering?: {
    lowestPrice?: number;
    highestPrice?: number;
    rating?: { from: number; to: number };
    durationInMinutes?: { from: number; to: number };
    tags?: number[];
  };
}

export interface ViatorLocation {
  ref?: string;
  name?: string;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    country?: string;
    postcode?: string;
  };
  coordinates?: {
    latitude: number;
    longitude: number;
  };
  googleMapsUrl?: string;
}

export interface ViatorLogistics {
  start?: Array<{
    location: ViatorLocation;
    description?: string;
    localizedDescription?: string;
  }>;
  end?: Array<{
    location: ViatorLocation;
    description?: string;
  }>;
  travelerPickup?: {
    allowCustomTravelerPickup?: boolean;
    pickupOptionType?: string;
    additionalInfo?: string;
    locations?: Array<{
      location: ViatorLocation;
      pickupType?: string;
    }>;
  };
  redemption?: {
    redemptionType?: string;
    locations?: Array<{
      location: ViatorLocation;
    }>;
  };
}

export interface ViatorProduct {
  productCode: string;
  title: string;
  description: string;
  duration?: {
    fixedDurationInMinutes?: number;
    variableDurationFromMinutes?: number;
    variableDurationToMinutes?: number;
  };
  pricing?: {
    summary: {
      fromPrice: number;
      fromPriceBeforeDiscount?: number;
    };
    currency: string;
  };
  reviews?: {
    totalReviews: number;
    combinedAverageRating: number;
  };
  images?: Array<{
    imageSource: string;
    caption?: string;
    isCover?: boolean;
    variants: Array<{
      url: string;
      width: number;
      height: number;
    }>;
  }>;
  flags?: string[];
  cancellationPolicy?: {
    type: string;
    description?: string;
    cancelIfBadWeather?: boolean;
    cancelIfInsufficientTravelers?: boolean;
    refundEligibility?: Array<{
      dayRangeMin?: number;
      dayRangeMax?: number;
      percentageRefundable: number;
    }>;
  };
  destinations?: Array<{
    ref: string;
    primary?: boolean;
  }>;
  tags?: Array<{
    tagId: number;
    allNamesByLocale?: Record<string, string>;
  }>;
  logistics?: ViatorLogistics;
  /** v2 logistics.travelerPickup, mapped once through the shared content-logistics envelope. */
  transport?: ContentLogisticsEnvelope["transport"];
  itinerary?: {
    itineraryType: string;
    duration?: {
      fixedDurationInMinutes?: number;
    };
    itineraryItems?: Array<{
      pointOfInterestLocation?: {
        location?: {
          name?: string;
          address?: string;
          coordinates?: {
            latitude: number;
            longitude: number;
          };
        };
      };
      description?: string;
      duration?: {
        fixedDurationInMinutes?: number;
      };
    }>;
  };
  inclusions?: Array<{
    otherDescription?: string;
    categoryDescription?: string;
    typeDescription?: string;
  }>;
  exclusions?: Array<{
    otherDescription?: string;
    categoryDescription?: string;
    typeDescription?: string;
  }>;
  additionalInfo?: string[];
  bookingConfirmationSettings?: {
    confirmationType: string;
    confirmationTypeDescription?: string;
  };
  productUrl?: string;
}

export interface ViatorDestination {
  destinationId: number;
  ref: string;
  name: string;
  type: string;
  parentId?: number;
  lookupId?: string;
  timeZone?: string;
  iataCode?: string;
  coordinates?: {
    latitude: number;
    longitude: number;
  };
}

export interface ViatorSearchResult {
  products: ViatorProduct[];
  totalCount: number;
}

export function withViatorTransport<T extends { logistics?: ViatorLogistics }>(product: T): T & { transport: ContentLogisticsEnvelope["transport"] } {
  return { ...product, transport: viatorPickupEnvelope(product).transport };
}

class ViatorService {
  isConfigured(): boolean {
    return !!VIATOR_API_KEY;
  }

  private async makeRequest<T>(endpoint: string, method: 'GET' | 'POST' = 'GET', body?: any): Promise<T> {
    if (!VIATOR_API_KEY) {
      throw new Error('VIATOR_API_KEY is not configured');
    }

    const url = `${VIATOR_BASE_URL}${endpoint}`;
    const headers: Record<string, string> = {
      'exp-api-key': VIATOR_API_KEY,
      'Accept': 'application/json;version=2.0',
      'Accept-Language': 'en-US',
    };

    if (method === 'POST' && body) {
      headers['Content-Type'] = 'application/json';
    }

    const options: RequestInit = {
      method,
      headers,
    };

    if (method === 'POST' && body) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Viator API error (${response.status}):`, errorText);
      const err = new Error(`Viator API error: ${response.status} - ${errorText}`) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }

    return response.json();
  }

  async searchByFreetext(searchTerm: string, currency: string = 'USD', count: number = 20): Promise<ViatorSearchResult> {
    if (!this.isConfigured()) {
      console.warn('[Viator] VIATOR_API_KEY not set – skipping searchByFreetext');
      return { products: [], totalCount: 0 };
    }
    try {
      const response = await this.makeRequest<any>('/search/freetext', 'POST', {
        searchTerm,
        searchTypes: [{ searchType: 'PRODUCTS', pagination: { start: 1, count } }],
        currency,
      });

      const products = response.products?.results || [];
      reportProviderResult("viator", products.length > 0 ? "ok" : "empty");
      return {
        products,
        totalCount: response.products?.totalCount || products.length,
      };
    } catch (error: any) {
      reportProviderResult("viator", error?.status ? outcomeFromHttpStatus(error.status) : "error", error?.message);
      console.error('Viator freetext search error:', error);
      return { products: [], totalCount: 0 };
    }
  }

  async searchProducts(params: ViatorSearchParams): Promise<ViatorSearchResult> {
    if (!this.isConfigured()) {
      console.warn('[Viator] VIATOR_API_KEY not set – skipping searchProducts');
      return { products: [], totalCount: 0 };
    }
    try {
      const requestBody: any = {
        currency: params.currency || 'USD',
        pagination: {
          start: 1,
          count: params.count || 20,
        },
      };

      if (params.destination) {
        requestBody.filtering = {
          ...params.filtering,
          destination: params.destination,
        };
      }

      if (params.startDate && params.endDate) {
        requestBody.filtering = {
          ...requestBody.filtering,
          startDate: params.startDate,
          endDate: params.endDate,
        };
      }

      if (params.sortOrder) {
        requestBody.sorting = { sort: params.sortOrder };
      }

      const response = await this.makeRequest<any>('/products/search', 'POST', requestBody);
      
      const products = response.products || [];
      reportProviderResult("viator", products.length > 0 ? "ok" : "empty");
      return {
        products,
        totalCount: response.totalCount || products.length,
      };
    } catch (error: any) {
      reportProviderResult("viator", error?.status ? outcomeFromHttpStatus(error.status) : "error", error?.message);
      console.error('Viator product search error:', error);
      return { products: [], totalCount: 0 };
    }
  }

  async getDestinations(): Promise<ViatorDestination[]> {
    if (!this.isConfigured()) {
      console.warn('[Viator] VIATOR_API_KEY not set – skipping getDestinations');
      return [];
    }
    try {
      const response = await this.makeRequest<any>('/destinations', 'GET');
      return response.destinations || [];
    } catch (error: any) {
      console.error('Viator destinations error:', error);
      return [];
    }
  }

  async getProductDetails(productCode: string): Promise<ViatorProduct | null> {
    try {
      const response = await this.makeRequest<ViatorProduct>(`/products/${productCode}`, 'GET');
      return withViatorTransport(response);
    } catch (error: any) {
      console.error('Viator product details error:', error);
      return null;
    }
  }

  async checkAvailability(productCode: string, travelDate: string, paxMix: Array<{ ageBand: string; numberOfTravelers: number }>): Promise<any> {
    if (!this.isConfigured()) {
      console.warn('[Viator] VIATOR_API_KEY not set – skipping checkAvailability');
      return null;
    }
    try {
      const response = await this.makeRequest<any>('/availability/check', 'POST', {
        productCode,
        travelDate,
        paxMix,
        currency: 'USD',
      });
      return response;
    } catch (error: any) {
      console.error('Viator availability check error:', error);
      return null;
    }
  }

  async getProductsByDestination(destinationName: string, params?: Partial<ViatorSearchParams>): Promise<ViatorSearchResult> {
    return this.searchByFreetext(destinationName, params?.currency || 'USD', params?.count || 20);
  }
}

export const viatorService = new ViatorService();

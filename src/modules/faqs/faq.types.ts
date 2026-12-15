export type FaqScope = 'POOJA_SPECIFIC' | 'GLOBAL_FALLBACK' | 'MERGED' | 'GLOBAL';

export interface FaqItemDto {
  id: string;
  poojaId: string | null;
  question: string;
  answer: string;
  sortOrder: number;
  isActive?: boolean;
}

export interface FaqListResponseDto {
  poojaId: string | null;
  poojaSlug?: string;
  scope: FaqScope;
  total: number;
  faqs: FaqItemDto[];
}

export interface GetPoojaFaqsOptions {
  includeGlobal?: boolean;
}

export interface ListPublicFaqsQuery {
  poojaId?: string;
  poojaSlug?: string;
  includeGlobal?: boolean;
}

export interface ListAdminFaqsQuery {
  poojaId?: string;
  globalOnly?: boolean;
  includeInactive?: boolean;
}

export interface CreateFaqDto {
  poojaId?: string | null;
  question: string;
  answer: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateFaqDto {
  poojaId?: string | null;
  question?: string;
  answer?: string;
  sortOrder?: number;
  isActive?: boolean;
}

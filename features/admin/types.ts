export type Hub = {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  status: string;
  notes?: string;
  created_at?: string;
  created_by?: string;
  created_by_name?: string;
  created_by_code?: string;
  distributor_count?: number;
  admin_count?: number;
  distributors?: UserRow[];
  admins?: UserRow[];
};

export type UserRow = {
  id: string;
  user_type: string;
  full_name: string;
  name_source?: string | null;
  code?: string;
  mobile: string;
  email?: string;
  status: string;
  parent_name?: string;
  parent_id?: string;
  hub_id?: string;
  hub_name?: string;
  hub_names?: string;
  hub_code?: string;
  shop_name?: string;
  retailer_city?: string;
  retailer_state?: string;
  retailer_pincode?: string;
  city?: string;
  state?: string;
  pincode?: string;
  kyc_status?: string;
  identity_status?: string;
  bank_verification_status?: string;
  personal_status?: string;
  business_status?: string;
  agreement_status?: string;
  personal_identity_verified?: boolean;
  business_verified?: boolean;
  aadhaar_pan_linked?: boolean;
  face_review_status?: string;
  progress_headline?: string;
  progress_state?: string;
  created_at?: string;
  created_by?: string;
  created_by_name?: string;
  created_by_code?: string;
};

export type DistributorDirectoryRow = UserRow & {
  assigned_here: boolean;
};

export type AdminDirectoryRow = UserRow & {
  hub_names: string;
  assigned_here: boolean;
};

export type WalletInfo = {
  walletId: string;
  availableBalance: number;
  holdBalance: number;
  status: string;
};

export type UserDetail = UserRow & {
  retailers?: UserRow[];
  distributors?: (UserRow & { retailer_count?: number })[];
  assignedHubs?: (Hub & { assigned_at?: string })[];
  platformStats?: {
    totalHubs: number;
    totalDistributors: number;
    totalRetailers: number;
  };
  wallet?: WalletInfo | null;
  recentTransactions?: TxnRow[];
  commissionEarned?: number;
  kyc?: {
    shop_name?: string;
    city?: string;
    state?: string;
    pincode?: string;
    gstin?: string;
    kyc_status?: string;
    identity_status?: string;
    bank_verification_status?: string;
    personal_status?: string;
    business_status?: string;
    agreement_status?: string;
    personal_identity_verified?: boolean;
    business_verified?: boolean;
    aadhaar_pan_linked?: boolean;
    face_review_status?: string;
    entity_type?: string;
    locations?: { step: string; latitude?: number | string; longitude?: number | string; created_at?: string }[];
    bank_status?: string;
    banks?: { bank_name?: string; status?: string; last_message?: string }[];
    paysprint_onboard_issued_at?: string | null;
    rejection_reason?: string;
    aadhaar_last4?: string;
    pan_last4?: string;
    selfie_url?: string | null;
    business_review_note?: string | null;
  } | null;
  activation?: {
    canActivate?: boolean;
    latest?: { id: string; status: string; amount?: number; utr?: string } | null;
  };
};

export type TxnRow = {
  id: string;
  txn_type: string;
  state: string;
  amount: number;
  fee?: number;
  partner_ref?: string;
  failure_reason?: string;
  created_at?: string;
  agent_name?: string;
  provider_code?: string | null;
  pipe_code?: string | null;
};

export type PlatformService = {
  code: string;
  name: string;
  description: string;
  enabled: boolean;
};

export type CommissionSlab = {
  id?: string;
  slabMin: number;
  slabMax: number;
  source: "BANK" | "CUSTOMER" | "RETAILER";
  mode: "FIXED" | "PERCENT";
  value: number;
  customerChargeMin: number;
  retailerSplit: number;
  distributorSplit: number;
  hubSplit: number;
  platformSplit: number;
};

export type ServiceCommission = {
  serviceCode: string;
  name?: string;
  description?: string;
  txnType: string;
  slabs: CommissionSlab[];
  customerCapable: boolean;
  vendorCommission?: number;
};

export type PlatformLedgerEntry = {
  id: number;
  entry_date?: string;
  created_at?: string;
  txn_type: string;
  entry_kind: string;
  direction: "CREDIT" | "DEBIT";
  amount: number;
  counterparty_type: string;
  counterparty_ref?: string | null;
  narration?: string;
  transaction_id?: string | null;
  retailer_name?: string | null;
  distributor_name?: string | null;
  hub_name?: string | null;
};

export type FdCatalogItem = {
  code: string;
  name: string;
  product_key: string;
  rail: string;
  apply_url?: string | null;
  active: boolean;
};

export type FdProvider = {
  code: string;
  name: string;
  enabled: boolean;
  novu: boolean;
  fallback_rank: number;
  commission_txn_type: string;
  catalog_items?: FdCatalogItem[];
  commission_rule?: {
    id?: string;
    commission_type?: string;
    flat_fee?: number;
    retailer_amount?: number;
    distributor_amount?: number;
    profit_per_card?: number;
    total_rate_bp?: number;
    slab_min?: number;
    slab_max?: number;
    retailer_share_pct?: number;
    distributor_share_pct?: number;
    platform_share_pct?: number;
  };
};

export type FdBudgetBand = {
  id: string;
  slab_min: number;
  slab_max: number;
  preferred_provider: string;
  preferred_provider_name?: string;
  preference_rank?: number;
};

export type FdCardSku = {
  code: string;
  name: string;
  product_key: string;
  provider: string;
  provider_name: string;
  provider_enabled: boolean;
  novu: boolean;
  rail: string;
  apply_url?: string | null;
  active: boolean;
  sort_order: number;
};

export type FdCommissionTier = {
  id: string;
  provider_code: string;
  provider_name?: string;
  cards_min: number;
  cards_max: number;
  fixed_amount_per_card: number;
  retailer_share_pct: number;
  distributor_share_pct: number;
  platform_share_pct: number;
};

export type FdProviderDesk = {
  code: string;
  name: string;
  fallback_rank?: number;
};

export type PlatformSetting = {
  key: string;
  value: string;
  label: string;
};

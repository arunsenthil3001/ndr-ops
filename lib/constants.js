export const ATTEMPT_COST = { DSO: 22, RUH: 22 };   // AED / SAR per wasted attempt
export const RTO_COST     = { DSO: 45, RUH: 45 };   // AED / SAR per RTO

export const WAVE_WINDOWS = {
  1: { label: 'Wave 1', dispatch: '08:00', close: '11:00' },
  2: { label: 'Wave 2', dispatch: '13:00', close: '16:00' },
  3: { label: 'Wave 3', dispatch: '17:00', close: '20:00' },
};

export const HUB_META = {
  DSO: { city: 'Dubai', currency: 'AED', country: 'UAE' },
  RUH: { city: 'Riyadh', currency: 'SAR', country: 'KSA' },
};

export const WA_TEMPLATES = {
  WARNING:
    'Hi [name], we noticed some delivery attempts today may need review. ' +
    'Please ensure each attempt is properly completed before marking.',
  RETURN:
    'Please complete your current delivery and return to hub for end-of-shift check-in.',
};

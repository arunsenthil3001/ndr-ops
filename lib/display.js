// ── Jargon-free display translations ─────────────────────────────────────────

export const REASON_DISPLAY = {
  CUSTOMER_UNAVAILABLE:             'Customer was not home',
  CUSTOMER_UNAVAILABLE_PRAYER_TIME: 'Customer was at prayer',
  CUSTOMER_REFUSED_COD:             'Customer refused to pay',
  CUSTOMER_REFUSED_ITEM:            'Customer rejected the item',
  WRONG_ADDRESS:                    'Address couldn\'t be found',
  PHONE_UNREACHABLE:                'Couldn\'t reach customer',
  ACCESS_DENIED:                    'Couldn\'t access the building',
  BUILDING_NO_MALE_ACCESS:          'Building requires female rider',
  ADDRESS_LANDMARK_NOT_FOUND:       'Landmark not in our maps',
  COD_AMOUNT_DISPUTED:              'Customer questioned the amount',
  CUSTOMER_WANTS_OPEN_BOX:          'Customer wanted to inspect before paying',
  SHIPMENT_DAMAGED:                 'Item arrived damaged',
  CUSTOMER_REQUESTED_RESCHEDULE:    'Customer asked to reschedule',
  DUPLICATE_ORDER_CANCELLED:        'Duplicate order — cancelled',
  WEATHER_DELAY:                    'Delayed due to weather',
};

export function displayReason(code) {
  return REASON_DISPLAY[code] || (code || '').replace(/_/g, ' ').toLowerCase()
    .replace(/^\w/, c => c.toUpperCase());
}

// Deterministic name + phone from customer_id string
const FIRST = ['Ahmed','Mohammed','Fatima','Sara','Omar','Khalid','Nour','Tariq',
  'Layla','Hassan','Aisha','Ibrahim','Mariam','Yousef','Reem','Ali','Hana','Faris',
  'Dana','Sami','Zainab','Majid','Lina','Rashid'];
const LAST  = ['Al-Mansouri','Al-Rashidi','Al-Farsi','Al-Zahra','Mohammed','Hassan',
  'Al-Maliki','Al-Harbi','Al-Ghamdi','Al-Shehri','Al-Otaibi','Al-Zahrani',
  'Al-Asmari','Ibrahim','Abdullah','Al-Qahtani','Al-Dosari','Al-Mutairi'];

function hashCode(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function customerName(customerId) {
  if (!customerId) return 'Unknown customer';
  const h = hashCode(customerId);
  return `${FIRST[h % FIRST.length]} ${LAST[(h >> 4) % LAST.length]}`;
}

export function maskedPhone(customerId, hubId) {
  // Deterministic but looks real; full number in href
  const h = hashCode(customerId || '');
  const prefix = hubId === 'RUH' ? '+966' : '+971';
  const mid = 50 + (h % 9);
  const num = 1000000 + (h % 8999999);
  const full = `${prefix}${mid}${num}`;
  // Masked display: show first 5 + last 2 digits
  const digits = `${mid}${num}`;
  return {
    full,
    display: `${prefix} ${mid}X XXX XX${digits.slice(-2)}`,
  };
}

export function fmt(n, currency = 'AED') {
  return `${currency} ${Number(n || 0).toLocaleString('en', { maximumFractionDigits: 0 })}`;
}

export function timeAgo(isoString) {
  if (!isoString) return '';
  const diff = (Date.now() - new Date(isoString).getTime()) / 60000;
  if (diff < 1) return 'just now';
  if (diff < 60) return `${Math.round(diff)}m ago`;
  return `${Math.round(diff / 60)}h ago`;
}

export function formatTime(isoString) {
  if (!isoString) return '';
  return new Date(isoString).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

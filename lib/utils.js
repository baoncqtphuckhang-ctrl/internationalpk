/**
 * Các hàm tiện ích dùng chung cho hệ thống MISA Pro
 */

export const EXPENSE_CATEGORIES = [
    { code: '621', name: 'Vật tư chính' }, { code: '622', name: 'Chi nhân công' },
    { code: '623', name: 'Vật tư phụ' }, { code: '6412', name: 'Vận chuyển' },
    { code: '6413', name: 'Hồ sơ CN' }, { code: '6415', name: 'Chi phí tiếp khách' },
    { code: '6417.1', name: 'Bồi dưỡng' }, { code: '6417.2', name: 'Hỗ trợ' },
    { code: '6418', name: 'CP Bảo hiểm TN' }, { code: '6421', name: 'Phí chuyển tiền' },
    { code: '6427', name: 'Lương kĩ thuật' }, { code: '6428', name: 'Chi phí khác' },
    { code: '811', name: 'Xử lý hợp thức' }, { code: '6417.3', name: 'Chi phí gửi' },
    { code: '999', name: 'Chi phí văn phòng' },
    { code: '131', name: 'Công nợ phải thu' },
];

// Đọc số tiền bằng chữ (Tiếng Việt)
export function docSoTiengViet(so) {
    const tien = ['', ' nghìn', ' triệu', ' tỷ', ' nghìn tỷ', ' triệu tỷ'];
    const words = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];

    let temp = typeof so === 'number' ? Math.floor(Math.abs(so)) : (Math.floor(Math.abs(parseFloat(String(so || '').replace(/[^0-9.-]/g, '')))) || 0);
    if (temp === 0) return 'Không đồng';
    if (isNaN(temp) || temp <= 0) return '';
    
    const readBlock = (n, full) => {
        let res = ""; 
        let tram = Math.floor(n / 100); 
        let chuc = Math.floor((n % 100) / 10); 
        let donvi = n % 10;
        
        if (full || tram > 0) res += words[tram] + " trăm ";
        if (chuc > 1) { 
            res += words[chuc] + " mươi "; 
            if (donvi === 1) res += "mốt "; 
            else if (donvi === 4) res += "tư "; 
            else if (donvi === 5) res += "lăm "; 
            else if (donvi !== 0) res += words[donvi] + " "; 
        }
        else if (chuc === 1) { 
            res += "mười "; 
            if (donvi === 5) res += "lăm "; 
            else if (donvi !== 0) res += words[donvi] + " "; 
        }
        else { 
            if (donvi > 0) { 
                if (full || tram > 0) res += "lẻ "; 
                res += words[donvi] + " "; 
            } 
        }
        return res;
    };

    let str = ""; 
    let block = 0; 
    while (temp > 0 && block < tien.length) {
        let n = temp % 1000; 
        temp = Math.floor(temp / 1000);
        if (n > 0) { 
            let blockStr = readBlock(n, temp > 0); 
            str = blockStr + tien[block] + " " + str; 
        }
        block++;
    }
    str = str.trim().replace(/\s+/g, ' ');
    if (!str) return 'Không đồng';
    return str.charAt(0).toUpperCase() + str.slice(1) + " đồng chẵn.";
}

export const formatCurrency = (amount) => {
    if (amount === null || amount === undefined || amount === '') return '0';
    if (amount === '-') return '-';
    
    let cleanStr = amount.toString();
    const num = Number(amount);
    if (!isNaN(num)) {
        cleanStr = Number(num.toFixed(4)).toString();
    }

    const parts = cleanStr.split('.');
    let intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    if (parts.length > 1) {
        return intPart + ',' + parts[1];
    }
    return intPart;
};

// Định dạng ngày tháng VN
export const formatDateVN = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return dateString;
    return date.toLocaleDateString('vi-VN');
};

// Định dạng ngày giờ VN (VD: 14:30 13/10/2026 hoặc 13/10/2026 14:30)
export const formatDateTimeVN = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return dateString;
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes} ${date.toLocaleDateString('vi-VN')}`;
};


// Chuyển đổi số kiểu Việt Nam (hỗ trợ số nguyên và số thập phân)
export const parseVietnameseNumber = (str) => {
    if (str === null || str === undefined || str === '') return '';
    const s = str.toString().toLowerCase().trim();
    
    let multiplier = 1;
    let stringToProcess = s;

    // Hỗ trợ nhập nhanh k (nghìn), m/tr (triệu), b/t (tỷ)
    if (s.endsWith('k')) {
        multiplier = 1000;
        stringToProcess = s.slice(0, -1);
    } else if (s.endsWith('m') || s.endsWith('tr')) {
        multiplier = 1000000;
        stringToProcess = s.replace(/m$|tr$/, '');
    } else if (s.endsWith('b') || s.endsWith('t')) {
        multiplier = 1000000000;
        stringToProcess = s.replace(/b$|t$/, '');
    }

    let cleaned = stringToProcess.replace(/[^0-9.,-]/g, '');
    if (!cleaned) return '';
    
    const commaCount = (cleaned.match(/,/g) || []).length;
    const dotCount = (cleaned.match(/\./g) || []).length;

    // Nếu gõ 800,000 (1 dấu phẩy, theo sau là 3 chữ số) -> hiểu là phân cách hàng nghìn
    if (commaCount === 1 && dotCount === 0 && cleaned.match(/,\d{3}$/)) {
        cleaned = cleaned.replace(/,/g, '');
    } else if (commaCount > 1) {
        cleaned = cleaned.replace(/,/g, '');
    } else if (commaCount === 1) {
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
        cleaned = cleaned.replace(/\./g, '');
    }

    if (cleaned.endsWith('.')) return cleaned;
    if (cleaned.match(/\.\d*0$/)) return cleaned;
    if (cleaned === '-') return '-';

    const val = parseFloat(cleaned);
    return isNaN(val) ? '' : val * multiplier;
};

// Chuyển đổi ngày kiểu VN (DD/MM/YYYY) sang chuẩn ISO (YYYY-MM-DD)
// Trả về khóa tháng 'YYYY-MM' từ chuỗi ngày (YYYY-MM-DD, ISO hoặc DD/MM/YYYY)
export const toMonthKey = (dateStr) => {
    if (!dateStr) return '';
    const s = dateStr.toString().trim();
    const iso = s.match(/^(\d{4})[-/](\d{1,2})/);
    if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}`;
    const vn = parseDateVN(s);
    return vn ? vn.slice(0, 7) : '';
};

export const parseDateVN = (dateStr) => {
    if (!dateStr) return null;
    const s = dateStr.toString().trim().replace(/[-]/g, '/');
    if (s.match(/^\d{4}\/\d{2}\/\d{2}$/)) return s.replace(/\//g, '-');
    const parts = s.split('/');
    if (parts.length === 3) {
        let day = parts[0].padStart(2, '0');
        let month = parts[1].padStart(2, '0');
        let year = parts[2];
        if (year.length === 2) year = '20' + year;
        if (year.length === 4) return `${year}-${month}-${day}`;
    }
    return null;
};

// Hàm tính toán tự động ngày lễ Việt Nam (Dương lịch & Âm lịch quy đổi)
export const getVietnameseHolidays = (year, month) => {
    const solarHolidays = [];
    if (month === 1) solarHolidays.push(1); // Tết Dương lịch
    if (month === 4) solarHolidays.push(30); // Giải phóng miền Nam
    if (month === 5) solarHolidays.push(1); // Quốc tế lao động
    if (month === 9) solarHolidays.push(2); // Quốc khánh
    
    // Giỗ Tổ, Tết Âm quy ra Dương cho 2024-2030
    const lunarToSolar = {
        2024: { '04-18': [10, 3], '02-08': 'Tet', '02-09': 'Tet', '02-10': 'Tet', '02-11': 'Tet', '02-12': 'Tet', '02-13': 'Tet', '02-14': 'Tet' },
        2025: { '04-07': [10, 3], '01-28': 'Tet', '01-29': 'Tet', '01-30': 'Tet', '01-31': 'Tet', '02-01': 'Tet', '02-02': 'Tet', '02-03': 'Tet' },
        2026: { '04-26': [10, 3], '02-16': 'Tet', '02-17': 'Tet', '02-18': 'Tet', '02-19': 'Tet', '02-20': 'Tet', '02-21': 'Tet', '02-22': 'Tet' },
        2027: { '04-16': [10, 3], '02-05': 'Tet', '02-06': 'Tet', '02-07': 'Tet', '02-08': 'Tet', '02-09': 'Tet', '02-10': 'Tet', '02-11': 'Tet' },
        2028: { '04-04': [10, 3], '01-25': 'Tet', '01-26': 'Tet', '01-27': 'Tet', '01-28': 'Tet', '01-29': 'Tet', '01-30': 'Tet', '01-31': 'Tet' },
        2029: { '04-23': [10, 3], '02-12': 'Tet', '02-13': 'Tet', '02-14': 'Tet', '02-15': 'Tet', '02-16': 'Tet', '02-17': 'Tet', '02-18': 'Tet' },
        2030: { '04-12': [10, 3], '02-01': 'Tet', '02-02': 'Tet', '02-03': 'Tet', '02-04': 'Tet', '02-05': 'Tet', '02-06': 'Tet', '02-07': 'Tet' }
    };
    
    const yearHolidays = lunarToSolar[year] || {};
    Object.keys(yearHolidays).forEach(dateStr => {
        const [m, d] = dateStr.split('-').map(Number);
        if (m === month) {
            solarHolidays.push(d);
        }
    });

    return solarHolidays;
};

// Dynamic storage public URL resolver (hỗ trợ đường dẫn tương đối và tự động tương thích khi đổi domain Supabase)
export const getStoragePublicUrl = (pathOrUrl = '') => {
    if (!pathOrUrl) return '';
    if (typeof pathOrUrl !== 'string') return '';
    
    if (pathOrUrl.startsWith('data:') || pathOrUrl.startsWith('blob:')) {
        return pathOrUrl;
    }

    const activeUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    
    let storagePath = pathOrUrl;
    const match = pathOrUrl.match(/\/storage\/v1\/object\/public\/(.+)$/i) || pathOrUrl.match(/\/object\/public\/(.+)$/i);
    if (match && match[1]) {
        storagePath = match[1];
    } else if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
        return pathOrUrl;
    }

    const cleanPath = storagePath.startsWith('/') ? storagePath.slice(1) : storagePath;
    if (!activeUrl) return pathOrUrl;

    if (cleanPath.startsWith('invoices/')) {
        return `${activeUrl}/storage/v1/object/public/${cleanPath}`;
    }
    return `${activeUrl}/storage/v1/object/public/invoices/${cleanPath}`;
};

export const normalizePdfUrl = getStoragePublicUrl;

// Hàm so sánh và sắp xếp thứ tự đợt thanh toán chuẩn (Tạm ứng -> Đợt 1..N -> Quyết toán -> GTBL)
export const comparePhases = (a = '', b = '') => {
    const normA = String(a || '').trim().toLowerCase();
    const normB = String(b || '').trim().toLowerCase();
    
    if (normA === normB) return 0;

    const isAdvanceA = normA.includes('tạm ứng') || normA === 'tam ung';
    const isAdvanceB = normB.includes('tạm ứng') || normB === 'tam ung';
    if (isAdvanceA && !isAdvanceB) return -1;
    if (!isAdvanceA && isAdvanceB) return 1;

    const isGtblA = normA.includes('gtbl') || normA.includes('bảo hành');
    const isGtblB = normB.includes('gtbl') || normB.includes('bảo hành');

    const isSettlementA = normA.includes('quyết toán') || normA.includes('quyet toan');
    const isSettlementB = normB.includes('quyết toán') || normB.includes('quyet toan');

    if (isGtblA && !isGtblB) return 1;
    if (!isGtblA && isGtblB) return -1;

    if (isSettlementA && !isSettlementB) return isGtblB ? -1 : 1;
    if (!isSettlementA && isSettlementB) return isGtblA ? 1 : -1;

    const numA = parseFloat(normA.match(/\d+(\.\d+)?/)?.[0] || '0');
    const numB = parseFloat(normB.match(/\d+(\.\d+)?/)?.[0] || '0');

    if (numA !== numB) return numA - numB;
    return normA.localeCompare(normB);
};

export const sortPhases = (phases = []) => {
    return [...new Set((phases || []).filter(Boolean))].sort(comparePhases);
};


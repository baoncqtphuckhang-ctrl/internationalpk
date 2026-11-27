import React, { useState, useEffect, useMemo } from 'react';
import { Download, Printer, Plus, Trash2, Calendar, CheckSquare, List, Save, Archive, X, ChevronDown, ChevronRight, Settings, Banknote, RotateCcw, Eye, EyeOff } from 'lucide-react';
import { formatCurrency, getVietnameseHolidays } from '@/lib/utils';
import { supabase } from '@/lib/supabase';

const DEPARTMENTS = ['VĂN PHÒNG', 'KỸ THUẬT', 'KỸ THUẬT GONDOLA', 'Khác...'];

const NumberInput = ({ value, onChange, className, isDecimal = false }) => {
    const displayValue = useMemo(() => {
        if (value === '' || value === null || value === undefined) return '';
        if (isDecimal) return value.toString();
        if (value === '-') return '-';
        return new Intl.NumberFormat('vi-VN').format(value);
    }, [value, isDecimal]);

    const handleChange = (e) => {
        const val = e.target.value;
        if (val === '') {
            onChange('');
            return;
        }
        
        if (isDecimal) {
            const cleaned = val.replace(/[^0-9.]/g, '');
            onChange(cleaned);
            return;
        }

        const isNegative = val.startsWith('-');
        const numericStr = val.replace(/\D/g, '');
        
        if (numericStr === '') {
            onChange(isNegative ? '-' : '');
            return;
        }
        
        let num = parseInt(numericStr, 10);
        if (isNegative) num = -num;
        onChange(num);
    };


    return (
        <input 
            type="text" 
            value={displayValue} 
            onChange={handleChange} 
            className={className} 
        />
    );
};

const getDefaultAttendance = (year, month) => {
    const daysInMonth = new Date(year, month, 0).getDate();
    const att = {};
    for (let i = 1; i <= daysInMonth; i++) {
        const isSunday = new Date(year, month - 1, i).getDay() === 0;
        att[i] = isSunday ? 0 : 1;
    }
    return att;
};

const cloneData = (data) => JSON.parse(JSON.stringify(data));

const calcStandardDays = (year, month) => {
    const daysInMonth = new Date(year, month, 0).getDate();
    let sundays = 0;
    for (let i = 1; i <= daysInMonth; i++) {
        if (new Date(year, month - 1, i).getDay() === 0) sundays++;
    }
    return daysInMonth - sundays;
};

export const INITIAL_DATA = [
    { id: 'dep-1', department: 'VĂN PHÒNG', isDepartment: true, isCustomDept: false },
    { id: '1', name: 'Trần Thiên Chí Bình', basic_salary: 24255000, phone_allowance: 300000, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 10000000, other_additions: 0, cash: 0, notes: '(11) TRỪ TIỀN MƯỢN 17/10/2023 LẦN 5', bank_account: '108866666699', bank_account_name: 'TRẦN THIÊN CHÍ BÌNH', bank_name: 'VIETINBANK' },
    { id: '2', name: 'Nguyễn Chí Bảo', basic_salary: 18000000, phone_allowance: 0, parking_allowance: 300000, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '106881335836', bank_account_name: 'NGUYỄN CHÍ BẢO', bank_name: 'VIETINBANK' },
    { id: '3', name: 'Bùi Thị Tú Hoan', basic_salary: 15000000, phone_allowance: 0, parking_allowance: 250000, makeup_allowance: 250000, insurance_salary: 5000000, advance: 7000000, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '0331000451713', bank_account_name: 'BÙI THỊ TÚ HOAN', bank_name: 'VIETCOMBANK' },
    { id: '4', name: 'Hồ Thị Mỹ Hảo', basic_salary: 13500000, phone_allowance: 0, parking_allowance: 350000, makeup_allowance: 350000, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '108867160453', bank_account_name: 'HỒ THỊ MỸ HẢO', bank_name: 'VIETINBANK' },
    { id: '5', name: 'Lê Nguyễn Thanh Thảo', basic_salary: 14200000, phone_allowance: 0, parking_allowance: 450000, makeup_allowance: 280002, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '100868205522', bank_account_name: 'LÊ NGUYỄN THANH THẢO', bank_name: 'VIETINBANK' },
    { id: '6', name: 'Huỳnh Thị Phương Lan', basic_salary: 8500000, phone_allowance: 0, parking_allowance: 250000, makeup_allowance: 161538, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '108873961138', bank_account_name: 'HUỲNH THỊ PHƯƠNG LAN', bank_name: 'VIETINBANK' },
    { id: '7', name: 'Trần Thị Lãnh', basic_salary: 14645000, phone_allowance: 0, parking_allowance: 150000, makeup_allowance: 153846, insurance_salary: 0, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '0531002516709', bank_account_name: 'TRẦN THỊ LÃNH', bank_name: 'VIETCOMBANK' },
    
    { id: 'dep-2', department: 'KỸ THUẬT', isDepartment: true, isCustomDept: false },
    { id: '8', name: 'Huỳnh Văn Trung', basic_salary: 15101250, phone_allowance: 200000, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '(12) phụ cấp đi CT Phú Quốc', bank_account: '108871646178', bank_account_name: 'HUỲNH VĂN TRUNG', bank_name: 'VIETINBANK' },
    { id: '9', name: 'Tăng Trung Hiếu', basic_salary: 18700000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '100868886488', bank_account_name: 'TĂNG TRUNG HIẾU', bank_name: 'VIETINBANK' },
    { id: '10', name: 'Phan Văn Toàn', basic_salary: 9800000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 0, advance: 0, other_deductions: 5000000, other_additions: 1500000, cash: 0, notes: '(11) trừ nợ mượn cty', bank_account: '', bank_account_name: '', bank_name: '' },
    { id: '11', name: 'Nguyễn Văn Xuân', basic_salary: 18150000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 5000000, other_additions: 0, cash: 0, notes: '(11) trả nợ mượn cty', bank_account: '105871545774', bank_account_name: 'NGUYỄN VĂN XUÂN', bank_name: 'VIETINBANK' },
    { id: '12', name: 'Nguyễn Hoàng Nam', basic_salary: 17650000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 5000000, other_additions: 0, cash: 0, notes: '(11) trả nợ mượn cty', bank_account: '103868665715', bank_account_name: 'NGUYỄN HOÀNG NAM', bank_name: 'VIETINBANK' },
    { id: '13', name: 'Lê Thị Thanh Kiều', basic_salary: 6400000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 0, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '100868165954', bank_account_name: 'LÊ THỊ THANH KIỀU', bank_name: 'VIETINBANK' },
    { id: '14', name: 'Nguyễn Thị Thu Loan', basic_salary: 14700000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 5000000, other_deductions: 2000000, other_additions: 625000, cash: 0, notes: '(11) trả nợ cty', bank_account: '100868102387', bank_account_name: 'NGUYỄN THỊ THU LOAN', bank_name: 'VIETINBANK' },
    { id: '15', name: 'Võ Ngọc Lâm', basic_salary: 10151250, phone_allowance: 200000, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 5000000, other_additions: 0, cash: 0, notes: '', bank_account: '101869102257', bank_account_name: 'VÕ NGỌC LÂM', bank_name: 'VIETINBANK' },
    { id: '16', name: 'Lê Thị Ngọc Trúc', basic_salary: 12800000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '103868218688', bank_account_name: 'LÊ THỊ NGỌC TRÚC', bank_name: 'VIETINBANK' },
    { id: '17', name: 'Trịnh Hữu Nghĩa', basic_salary: 15750000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 2000000, other_additions: 0, cash: 0, notes: '', bank_account: '105867160656', bank_account_name: 'TRỊNH HỮU NGHĨA', bank_name: 'VIETINBANK' },
    { id: '18', name: 'Ngô Thanh Sơn', basic_salary: 18151250, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '101868102217', bank_account_name: 'NGÔ THANH SƠN', bank_name: 'VIETINBANK' },
    { id: '19', name: 'Trần Tấn Ruội', basic_salary: 14700000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 1050000, cash: 0, notes: '', bank_account: '106867164487', bank_account_name: 'TRẦN TẤN RUỘI', bank_name: 'VIETINBANK' },
    { id: '20', name: 'Nguyễn Minh Nhật', basic_salary: 13000000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 0, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '0500755948488', bank_account_name: 'NGUYỄN MINH NHẬT', bank_name: 'MB BANK' },
    { id: '21', name: 'Lê Tấn Giang', basic_salary: 13200000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '107867160427', bank_account_name: 'LÊ TẤN GIANG', bank_name: 'VIETINBANK' },
    { id: '22', name: 'Lã Thị Thanh Phương', basic_salary: 10350000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 2070000, cash: 0, notes: '', bank_account: '0110459279', bank_account_name: 'LÃ THỊ THANH PHƯƠNG', bank_name: 'MB BANK' },
    { id: '23', name: 'Nguyễn Bảo Anh', basic_salary: 12600000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 0, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '1000676504', bank_account_name: 'NGUYỄN BẢO ANH', bank_name: 'MB BANK' },
    { id: '24', name: 'Nguyễn Văn Tài', basic_salary: 12000000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 0, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '108002611913', bank_account_name: 'NGUYỄN VĂN TÀI', bank_name: 'VIETINBANK' },
    { id: '25', name: 'Nguyễn Hữu Quốc Thịnh', basic_salary: 12600000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 0, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '060157070969', bank_account_name: 'NGUYỄN HỮU QUỐC THỊNH', bank_name: 'SACOMBANK' },
    
    { id: 'dep-3', department: 'KỸ THUẬT GONDOLA', isDepartment: true, isCustomDept: false },
    { id: '26', name: 'Nguyễn Bá Quí', basic_salary: 17650000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '105872658178', bank_account_name: 'NGUYỄN BÁ QUÍ', bank_name: 'VIETINBANK' },
    { id: '27', name: 'Trần Ngọc Phúc', basic_salary: 15600000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '105869188851', bank_account_name: 'TRẦN NGỌC PHÚC', bank_name: 'VIETINBANK' },
    { id: '28', name: 'Lương Văn Sang', basic_salary: 15600000, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 0, other_deductions: 0, other_additions: 0, cash: 0, notes: '', bank_account: '105821516645', bank_account_name: 'LƯƠNG VĂN SANG', bank_name: 'VIETINBANK' },
    { id: '29', name: 'Nguyễn Khắc Huỳnh', basic_salary: 14333333, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, insurance_salary: 5000000, advance: 4000000, other_deductions: 0, other_additions: 4400000, cash: 0, notes: '', bank_account: '105869389545', bank_account_name: 'NGUYỄN KHÁC HUỲNH', bank_name: 'VIETINBANK' },
];


const SALARY_COLUMNS = [
    { key: 'basic_salary', label: 'Lương chính (1)' },
    { key: 'phone_allowance', label: 'Điện thoại (2)' },
    { key: 'parking_allowance', label: 'Giữ xe (3)' },
    { key: 'makeup_allowance', label: 'Son phấn (4)' },
    { key: 'gondola_allowance', label: 'Gondola' },
    { key: 'laptop_allowance', label: 'Laptop' },
    { key: 'total_income_5', label: 'Tổng thu nhập (5)' },
    { key: 'actual_days', label: 'NC thực tế (6)' },
    { key: 'period_std_days', label: 'Công chuẩn (7)' },
    { key: 'total_actual_salary_8', label: 'Tổng lương thực tế (8)' },
    { key: 'insurance_salary', label: 'Lương đóng BHXH' },
    { key: 'dn_bhxh', label: 'DN BHXH (17%)' },
    { key: 'dn_bhyt', label: 'DN BHYT (3%)' },
    { key: 'dn_tnld', label: 'DN TNLĐ (0.5%)' },
    { key: 'dn_bhtn', label: 'DN BHTN (1%)' },
    { key: 'dn_total', label: 'DN Tổng trích' },
    { key: 'nld_bhxh', label: 'NLĐ BHXH (8%)' },
    { key: 'nld_bhyt', label: 'NLĐ BHYT (1.5%)' },
    { key: 'nld_bhtn', label: 'NLĐ BHTN (1%)' },
    { key: 'nld_total_9', label: 'NLĐ Trích trừ lương (9)' },
    { key: 'advance', label: 'Tạm ứng (10)' },
    { key: 'other_deductions', label: 'Trừ khác (11)' },
    { key: 'other_additions', label: 'Cộng khác (12)' },
    { key: 'overtime_pay', label: 'Tăng ca (13)' },
    { key: 'actual_receive', label: 'Thực lãnh' },
    { key: 'cash', label: 'Chi tiền mặt' },
    { key: 'remaining', label: 'Còn lại' },
    { key: 'notes', label: 'Ghi chú' },
    { key: 'bank_account', label: 'STK' },
    { key: 'bank_account_name', label: 'Tên chủ TK' },
    { key: 'bank_name', label: 'Ngân hàng' }
];

export default function EmployeeSalary({ currentUser, usersList = [], projects = [], refreshData }) {
    const userRole = (currentUser?.role || '').toUpperCase();
    const normRole = (currentUser?.role || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
    const isAdminUser = userRole === 'ADMIN' || normRole === 'ADMIN' || currentUser?.username?.toLowerCase() === 'admin';
    const isCostAccountant = userRole === 'KẾ TOÁN CHI PHÍ' || normRole === 'KE TOAN CHI PHI';
    const canAccessSalary = isAdminUser || isCostAccountant;

    if (!canAccessSalary) {
        return (
            <div className="p-8 text-center bg-white rounded-2xl shadow-sm border border-slate-200 my-6">
                <h3 className="text-xl font-bold text-rose-600 mb-2">Quyền truy cập bị từ chối</h3>
                <p className="text-slate-600">Tính năng Bảng lương nhân viên chỉ dành riêng cho tài khoản <strong>Admin</strong> và <strong>Kế toán chi phí</strong>.</p>
            </div>
        );
    }

    const [expandedPeriods, setExpandedPeriods] = useState([]);
    const [accountedTxs, setAccountedTxs] = useState([]);
    
    useEffect(() => {
        const fetchAccountedTxs = async () => {
            try {
                const { data } = await supabase.from('transactions').select('note').ilike('note', '%[CHI LƯƠNG]%');
                if (data) setAccountedTxs(data.map(d => d.note));
            } catch (e) {}
        };
        fetchAccountedTxs();
    }, []);
    
    const [employees, setEmployees] = useState([]);
    const [activeTab, setActiveTab] = useState('salary'); // 'salary' | 'attendance' | 'history'
    const [historySubTab, setHistorySubTab] = useState('salary'); // 'salary' | 'attendance'
    const [holidays, setHolidays] = useState({});
    const [systemModal, setSystemModal] = useState({ isOpen: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null, password: '', error: '' });
    
    const [hiddenCols, setHiddenCols] = useState([]);
    const [showColumnToggle, setShowColumnToggle] = useState(false);
    // Nhóm cột PHỤ CẤP (giữ xe, son phấn, trọ, laptop): mở rộng hoặc thu gọn thành 1 cột tổng
    const [allowOpen, setAllowOpen] = useState(true);
    useEffect(() => {
        try { const v = localStorage.getItem('salary_allowance_open'); if (v !== null) setAllowOpen(v === '1'); } catch (e) {}
    }, []);
    const [coreOpen, setCoreOpen] = useState(true);
    useEffect(() => {
        try { const v = localStorage.getItem('salary_core_open'); if (v !== null) setCoreOpen(v === '1'); } catch (e) {}
    }, []);
    const [dnOpen, setDnOpen] = useState(true);
    const [nldOpen, setNldOpen] = useState(true);
    useEffect(() => {
        try {
            const a = localStorage.getItem('salary_dn_open'); if (a !== null) setDnOpen(a === '1');
            const b = localStorage.getItem('salary_nld_open'); if (b !== null) setNldOpen(b === '1');
        } catch (e) {}
    }, []);
    const toggleDnOpen = () => setDnOpen(prev => { const n = !prev; try { localStorage.setItem('salary_dn_open', n ? '1' : '0'); } catch (e) {} return n; });
    const toggleNldOpen = () => setNldOpen(prev => { const n = !prev; try { localStorage.setItem('salary_nld_open', n ? '1' : '0'); } catch (e) {} return n; });
    const toggleCoreOpen = () => setCoreOpen(prev => { const n = !prev; try { localStorage.setItem('salary_core_open', n ? '1' : '0'); } catch (e) {} return n; });
    const toggleAllowOpen = () => setAllowOpen(prev => { const n = !prev; try { localStorage.setItem('salary_allowance_open', n ? '1' : '0'); } catch (e) {} return n; });
    const allowSum = (o) => (Number(o?.parking_allowance) || 0) + (Number(o?.makeup_allowance) || 0) + (Number(o?.gondola_allowance) || 0) + (Number(o?.laptop_allowance) || 0);

    const toggleColVisibility = (colKey) => {
        setHiddenCols(prev => prev.includes(colKey) ? prev.filter(c => c !== colKey) : [...prev, colKey]);
    };
    const isColVisible = (colKey) => !hiddenCols.includes(colKey);

    const [allocationModal, setAllocationModal] = useState({ isOpen: false, empId: null, name: '', month: '', allocations: [] });
    const [paymentModal, setPaymentModal] = useState({ isOpen: false, empId: null, empName: '', department: '', amount: 0, code: '6421', corresponding_account: '1111', recipient: '', note: '', allocations: [{id: Date.now(), project_name: '', from_date: '', to_date: '', ratio: 0}], monthId: null, globalStandardDays: 26, actualSalary: 0, companyBhxh: 0, otherAdditions: 0, remaining: 0 });
    const [leaveModal, setLeaveModal] = useState({ isOpen: false, empId: null, name: '', currentBalance: 0 });
    const [addEmployeeModal, setAddEmployeeModal] = useState({ isOpen: false });
    const [newEmpData, setNewEmpData] = useState({
        name: '', department: 'VĂN PHÒNG', customDepartment: '', basic_salary: '', phone_allowance: '', parking_allowance: '', makeup_allowance: '', gondola_allowance: '', laptop_allowance: '', insurance_salary: '', leave_balance: ''
    });
    const [historyRecords, setHistoryRecords] = useState({});
    const [draftRecords, setDraftRecords] = useState({});
    const [historyTransactions, setHistoryTransactions] = useState({});
    const [salaryTxModal, setSalaryTxModal] = useState({ isOpen: false, monthId: null, data: null, selectedProject: '' });
    const [viewingHistoryId, setViewingHistoryId] = useState(null);
    const [createPeriodModal, setCreatePeriodModal] = useState({ isOpen: false, periodName: '', copyFrom: '' });
    
    const today = new Date();
    const [selectedMonth, setSelectedMonth] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`);
    const [globalStandardDays, setGlobalStandardDays] = useState(26);
    const [daysInMonthCount, setDaysInMonthCount] = useState(30);
    const [yearMonth, setYearMonth] = useState({ y: today.getFullYear(), m: today.getMonth() + 1 });
    const [isDbStorage, setIsDbStorage] = useState(false);
    const [initialLoaded, setInitialLoaded] = useState(false);

    const employeesRef = React.useRef(employees);
    const draftRecordsRef = React.useRef(draftRecords);
    const globalStandardDaysRef = React.useRef(globalStandardDays);
    const historyRecordsRef = React.useRef(historyRecords);
    const selectedMonthRef = React.useRef(selectedMonth);
    const skipDraftSyncRef = React.useRef(true);

    useEffect(() => { employeesRef.current = employees; }, [employees]);
    useEffect(() => { draftRecordsRef.current = draftRecords; }, [draftRecords]);
    useEffect(() => { globalStandardDaysRef.current = globalStandardDays; }, [globalStandardDays]);
    useEffect(() => { historyRecordsRef.current = historyRecords; }, [historyRecords]);
    useEffect(() => { selectedMonthRef.current = selectedMonth; }, [selectedMonth]);

    const persistPeriodToDraft = (monthId, emps, stdDays) => {
        if (!monthId || historyRecordsRef.current[monthId]) return;
        if (!emps || emps.length === 0) return;
        setDraftRecords(prev => ({
            ...prev,
            [monthId]: {
                ...(prev[monthId] || {}),
                timestamp: new Date().toISOString(),
                globalStandardDays: stdDays ?? prev[monthId]?.globalStandardDays ?? globalStandardDaysRef.current,
                employees: cloneData(emps)
            }
        }));
    };

    const normalizeSalaryHistoryRecord = (item) => {
        const emps = item.employees_data || [];
        const metadata = emps.find(e => e.id === 'metadata_holidays');
        return {
            timestamp: item.timestamp,
            globalStandardDays: item.global_standard_days,
            holidays: metadata ? cloneData(metadata.holidays) : [],
            base_month: metadata?.base_month,
            employees: cloneData(emps.filter(e => e.id !== 'metadata_holidays'))
        };
    };

    const upsertDraftRecordToDb = async (monthId, draftData) => {
        if (!monthId || !draftData?.employees?.length || historyRecordsRef.current[monthId]) return;
        const { error } = await supabase.from('salary_history').upsert([{
            month_id: `${monthId}-DRAFT`,
            timestamp: draftData.timestamp || new Date().toISOString(),
            global_standard_days: draftData.globalStandardDays,
            employees_data: draftData.employees
        }], { onConflict: 'month_id' });
        if (error) throw error;
    };

    const applySalaryHistoryRows = (rows, { replace = false } = {}) => {
        const nextHistory = {};
        const serverDrafts = {};

        (rows || []).forEach(item => {
            const recordData = normalizeSalaryHistoryRecord(item);
            if (item.month_id.endsWith('-DRAFT')) {
                serverDrafts[item.month_id.replace('-DRAFT', '')] = recordData;
            } else {
                nextHistory[item.month_id] = recordData;
            }
        });

        setHistoryRecords(prev => replace ? nextHistory : { ...prev, ...nextHistory });
        setDraftRecords(prev => {
            const merged = replace ? {} : { ...prev };
            Object.keys(nextHistory).forEach(monthId => delete merged[monthId]);
            Object.entries(serverDrafts).forEach(([monthId, draft]) => {
                if (!nextHistory[monthId]) merged[monthId] = draft;
            });
            return merged;
        });

        const activeMonth = selectedMonthRef.current;
        if (activeMonth && serverDrafts[activeMonth] && !nextHistory[activeMonth] && !viewingHistoryId) {
            const draft = serverDrafts[activeMonth];
            skipDraftSyncRef.current = true;
            setGlobalStandardDays(draft.globalStandardDays || globalStandardDaysRef.current);
            setEmployees(draft.employees?.length ? cloneData(draft.employees) : []);
            queueMicrotask(() => { skipDraftSyncRef.current = false; });
        }

        return { historyMap: nextHistory, draftMap: serverDrafts };
    };

    const fetchSalaryHistoryFromDb = async ({ replace = false } = {}) => {
        const { data, error } = await supabase
            .from('salary_history')
            .select('month_id, timestamp, global_standard_days, employees_data')
            .order('timestamp', { ascending: false });
        if (error) throw error;
        return applySalaryHistoryRows(data, { replace });
    };

    const loadPeriodIntoEditor = (periodId) => {
        skipDraftSyncRef.current = true;
        if (!periodId) {
            setEmployees([]);
            queueMicrotask(() => { skipDraftSyncRef.current = false; });
            return;
        }
        const [yStr, mStr] = periodId.split('-');
        const y = parseInt(yStr, 10), m = parseInt(mStr, 10);
        const daysInMonth = new Date(y, m, 0).getDate();
        const draft = draftRecordsRef.current[periodId];
        const stdDays = draft?.globalStandardDays || calcStandardDays(y, m);
        setYearMonth({ y, m });
        setDaysInMonthCount(daysInMonth || 30);
        setGlobalStandardDays(stdDays);
        if (draft?.employees?.length > 0) {
            setEmployees(cloneData(draft.employees));
        } else {
            setEmployees([]);
        }
        queueMicrotask(() => { skipDraftSyncRef.current = false; });
    };

    const applyDefaultAllocations = (allocations, period) => {
        if (!allocations || allocations.length === 0) return [];
        
        const parts = period.split('-');
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10);
        const daysInMonth = new Date(year, month, 0).getDate();

        const N = allocations.length;
        return allocations.map((alloc, idx) => {
            const startDay = 1 + Math.floor((idx * daysInMonth) / N);
            const endDay = Math.floor(((idx + 1) * daysInMonth) / N);
            
            const from_date = `${period}-${String(startDay).padStart(2, '0')}`;
            const to_date = `${period}-${String(endDay).padStart(2, '0')}`;
            
            const diffDays = endDay - startDay + 1;
            const defaultRatio = Math.round((diffDays / daysInMonth) * 100);
            
            return {
                ...alloc,
                from_date,
                to_date,
                ratio: (alloc.ratio !== undefined && alloc.ratio !== null) ? alloc.ratio : defaultRatio
            };
        });
    };

    const handleUpdateAllocation = (empId, idx, field, val, period) => {
        const isActive = period === selectedMonth && !viewingHistoryId;

        if (isActive) {
            setEmployees(prev => prev.map(emp => {
                if (emp.id === empId) {
                    const currentPeriodAllocs = [...(emp.allocations?.[period] || [])];
                    if (currentPeriodAllocs[idx]) {
                        currentPeriodAllocs[idx] = { ...currentPeriodAllocs[idx], [field]: val };
                        // Auto jump dates if ratio is 100%
                        if (field === 'ratio' && val === 100) {
                            const parts = period.split('-');
                            const year = parseInt(parts[0], 10);
                            const month = parseInt(parts[1], 10);
                            const daysInMonth = new Date(year, month, 0).getDate();
                            currentPeriodAllocs[idx].from_date = `${period}-01`;
                            currentPeriodAllocs[idx].to_date = `${period}-${String(daysInMonth).padStart(2, '0')}`;
                        }
                        // Auto calculate ratio if from_date or to_date changes
                        if (field === 'from_date' || field === 'to_date') {
                            const target = currentPeriodAllocs[idx];
                            if (target.from_date && target.to_date) {
                                const from = new Date(target.from_date);
                                const to = new Date(target.to_date);
                                if (to >= from) {
                                    const parts = period.split('-');
                                    const year = parseInt(parts[0], 10);
                                    const month = parseInt(parts[1], 10);
                                    const daysInMonth = new Date(year, month, 0).getDate();
                                    const diffTime = Math.abs(to - from);
                                    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
                                    target.ratio = Math.round((diffDays / daysInMonth) * 100);
                                }
                            }
                        }
                    }
                    const updatedAllocations = { ...emp.allocations, [period]: currentPeriodAllocs };
                    return { ...emp, allocations: updatedAllocations };
                }
                return emp;
            }));
        } else {
            setHistoryRecords(prev => {
                const monthData = prev[period];
                if (!monthData) return prev;
                const newEmps = monthData.employees.map(emp => {
                    if (emp.id === empId) {
                        const currentPeriodAllocs = [...(emp.allocations?.[period] || [])];
                        if (currentPeriodAllocs[idx]) {
                            currentPeriodAllocs[idx] = { ...currentPeriodAllocs[idx], [field]: val };
                            // Auto jump dates if ratio is 100%
                            if (field === 'ratio' && val === 100) {
                                const parts = period.split('-');
                                const year = parseInt(parts[0], 10);
                                const month = parseInt(parts[1], 10);
                                const daysInMonth = new Date(year, month, 0).getDate();
                                currentPeriodAllocs[idx].from_date = `${period}-01`;
                                currentPeriodAllocs[idx].to_date = `${period}-${String(daysInMonth).padStart(2, '0')}`;
                            }
                            // Auto calculate ratio if from_date or to_date changes
                            if (field === 'from_date' || field === 'to_date') {
                                const target = currentPeriodAllocs[idx];
                                if (target.from_date && target.to_date) {
                                    const from = new Date(target.from_date);
                                    const to = new Date(target.to_date);
                                    if (to >= from) {
                                        const parts = period.split('-');
                                        const year = parseInt(parts[0], 10);
                                        const month = parseInt(parts[1], 10);
                                        const daysInMonth = new Date(year, month, 0).getDate();
                                        const diffTime = Math.abs(to - from);
                                        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
                                        target.ratio = Math.round((diffDays / daysInMonth) * 100);
                                    }
                                }
                            }
                        }
                        const updatedAllocations = { ...emp.allocations, [period]: currentPeriodAllocs };
                        return { ...emp, allocations: updatedAllocations };
                    }
                    return emp;
                });
                const updated = { ...monthData, employees: newEmps };
                
                const metadata = monthData.employees.find(e => e.id === 'metadata_holidays') || { id: 'metadata_holidays', holidays: [], base_month: period };
                const filteredEmps = newEmps.filter(e => e.id !== 'metadata_holidays');
                
                supabase.from('salary_history').update({
                    employees_data: [...filteredEmps, metadata]
                }).eq('month_id', period).then();
                
                return { ...prev, [period]: updated };
            });
        }
    };

    const handleAddAllocationRow = (empId, period) => {
        const isActive = period === selectedMonth && !viewingHistoryId;
        const newRow = { projectName: '', ratio: 0, from_date: '', to_date: '' };

        if (isActive) {
            setEmployees(prev => prev.map(emp => {
                if (emp.id === empId) {
                    const currentPeriodAllocs = [...(emp.allocations?.[period] || [])];
                    currentPeriodAllocs.push(newRow);
                    const updatedPeriodAllocs = applyDefaultAllocations(currentPeriodAllocs, period);
                    const updatedAllocations = { ...emp.allocations, [period]: updatedPeriodAllocs };
                    return { ...emp, allocations: updatedAllocations };
                }
                return emp;
            }));
        } else {
            setHistoryRecords(prev => {
                const monthData = prev[period];
                if (!monthData) return prev;
                const newEmps = monthData.employees.map(emp => {
                    if (emp.id === empId) {
                        const currentPeriodAllocs = [...(emp.allocations?.[period] || [])];
                        currentPeriodAllocs.push(newRow);
                        const updatedPeriodAllocs = applyDefaultAllocations(currentPeriodAllocs, period);
                        const updatedAllocations = { ...emp.allocations, [period]: updatedPeriodAllocs };
                        return { ...emp, allocations: updatedAllocations };
                    }
                    return emp;
                });
                const updated = { ...monthData, employees: newEmps };
                
                const metadata = monthData.employees.find(e => e.id === 'metadata_holidays') || { id: 'metadata_holidays', holidays: [], base_month: period };
                const filteredEmps = newEmps.filter(e => e.id !== 'metadata_holidays');
                
                supabase.from('salary_history').update({
                    employees_data: [...filteredEmps, metadata]
                }).eq('month_id', period).then();
                
                return { ...prev, [period]: updated };
            });
        }
    };

    const handleDeleteAllocationRow = (empId, idx, period) => {
        const isActive = period === selectedMonth && !viewingHistoryId;

        if (isActive) {
            setEmployees(prev => prev.map(emp => {
                if (emp.id === empId) {
                    const currentPeriodAllocs = (emp.allocations?.[period] || []).filter((_, i) => i !== idx);
                    const updatedPeriodAllocs = applyDefaultAllocations(currentPeriodAllocs, period);
                    const updatedAllocations = { ...emp.allocations, [period]: updatedPeriodAllocs };
                    return { ...emp, allocations: updatedAllocations };
                }
                return emp;
            }));
        } else {
            setHistoryRecords(prev => {
                const monthData = prev[period];
                if (!monthData) return prev;
                const newEmps = monthData.employees.map(emp => {
                    if (emp.id === empId) {
                        const currentPeriodAllocs = (emp.allocations?.[period] || []).filter((_, i) => i !== idx);
                        const updatedPeriodAllocs = applyDefaultAllocations(currentPeriodAllocs, period);
                        const updatedAllocations = { ...emp.allocations, [period]: updatedPeriodAllocs };
                        return { ...emp, allocations: updatedAllocations };
                    }
                    return emp;
                });
                const updated = { ...monthData, employees: newEmps };
                
                const metadata = monthData.employees.find(e => e.id === 'metadata_holidays') || { id: 'metadata_holidays', holidays: [], base_month: period };
                const filteredEmps = newEmps.filter(e => e.id !== 'metadata_holidays');
                
                supabase.from('salary_history').update({
                    employees_data: [...filteredEmps, metadata]
                }).eq('month_id', period).then();
                
                return { ...prev, [period]: updated };
            });
        }
    };

    const activatePeriod = (periodId, skipSaveMonth = null) => {
        const prevMonth = selectedMonthRef.current;
        if (prevMonth && prevMonth !== periodId && prevMonth !== skipSaveMonth && employeesRef.current.length > 0 && !historyRecordsRef.current[prevMonth]) {
            persistPeriodToDraft(prevMonth, employeesRef.current, globalStandardDaysRef.current);
        }
        setSelectedMonth(periodId);
        setViewingHistoryId(null);
        loadPeriodIntoEditor(periodId);
    };

    const togglePeriodExpand = (period) => {
        if (expandedPeriods.includes(period)) {
            if (period === selectedMonth) {
                persistPeriodToDraft(period, employeesRef.current, globalStandardDaysRef.current);
            }
            setExpandedPeriods(prev => prev.filter(p => p !== period));
        } else {
            setExpandedPeriods(prev => [...prev, period]);
            activatePeriod(period);
        }
    };

    const getIsHoliday = (day, specificMonth = selectedMonth, historyId = viewingHistoryId) => {
        if (historyId && historyRecords[historyId]) {
            return (historyRecords[historyId].holidays || []).includes(day);
        }
        
        const [yStr, mStr] = specificMonth.split('-');
        const y = parseInt(yStr, 10), m = parseInt(mStr, 10);
        const autoHolidays = getVietnameseHolidays(y, m) || [];
        const manualToggled = holidays[specificMonth] || [];
        
        const isAuto = autoHolidays.includes(day);
        const isManual = manualToggled.includes(day);
        return isAuto ? !isManual : isManual;
    };

    const getUsedLeaves = (emp, month) => {
        let used = 0;
        const monthAtt = emp.attendance?.[month] || {};
        Object.values(monthAtt).forEach(val => {
            if (val === 'P') used += 1;
            else if (val === 'P/2') used += 0.5;
        });
        return used;
    };

    const getRemainingLeaves = (emp, month) => {
        if (emp.leave_balance === 'N/A') return 'Không tính';
        return (Number(emp.leave_balance) || 0) - getUsedLeaves(emp, month);
    };

    const [createdPeriods, setCreatedPeriods] = useState(() => {
        if (typeof window !== 'undefined') {
            try { return JSON.parse(localStorage.getItem('misa_created_periods')) || []; } catch(e) { return []; }
        }
        return [];
    });

    const getDraftPeriods = () => {
        const drafts = new Set();
        // Only use draftRecords as the source of truth for draft periods
        Object.keys(draftRecords).forEach(m => drafts.add(m));
        const arr = Array.from(drafts).filter(m => !historyRecords[m]).sort().reverse();
        return arr;
    };

    // Save current employees state back into draftRecords for the given month
    const saveCurrentToDraftRecords = (monthId, emps) => {
        if (!monthId || historyRecords[monthId]) return;
        const empsToSave = emps || employees;
        if (!empsToSave || empsToSave.length === 0) return;
        persistPeriodToDraft(monthId, empsToSave, globalStandardDays);
    };

    const handleCreateNewPeriod = () => {
        const p = createPeriodModal.periodName.trim();
        if (!p) return;
        if (!/^\d{4}-\d{2}$/.test(p)) {
            setSystemModal({ isOpen: true, type: 'info', title: 'Lỗi', message: 'Vui lòng nhập định dạng YYYY-MM (ví dụ: 2026-07)' });
            return;
        }
        if (historyRecords[p]) {
            setSystemModal({ isOpen: true, type: 'info', title: 'Lỗi', message: `Kỳ lương ${p} đã tồn tại trong Lịch sử. Bạn không thể tạo lại!` });
            return;
        }
        if (draftRecords[p]) {
            setSystemModal({ isOpen: true, type: 'info', title: 'Lỗi', message: `Kỳ lương nháp ${p} đã tồn tại!` });
            return;
        }

        const [yStr, mStr] = p.split('-');
        const y = parseInt(yStr, 10), m = parseInt(mStr, 10);
        const stdDays = calcStandardDays(y, m);

        const copyFrom = createPeriodModal.copyFrom || selectedMonth;
        let sourceEmps = [];
        let isFromHistory = false;
        if (copyFrom) {
            if (draftRecords[copyFrom]) {
                sourceEmps = cloneData(draftRecords[copyFrom].employees || []);
            } else if (historyRecords[copyFrom]) {
                sourceEmps = cloneData(historyRecords[copyFrom].employees || []);
                isFromHistory = true;
            }
        }

        const baseEmps = sourceEmps.length > 0 ? sourceEmps : cloneData(employees);
        const globalEmpsMap = employees.reduce((acc, e) => { acc[e.id] = e; return acc; }, {});
        const newEmployees = baseEmps.map(originalEmp => {
            let emp = originalEmp;
            if (sourceEmps.length > 0 && globalEmpsMap[emp.id]) {
                const globalEmp = globalEmpsMap[emp.id];
                emp = {
                    ...emp,
                    name: globalEmp.name,
                    department: globalEmp.department,
                    basic_salary: globalEmp.basic_salary,
                    phone_allowance: globalEmp.phone_allowance,
                    parking_allowance: globalEmp.parking_allowance,
                    makeup_allowance: globalEmp.makeup_allowance,
                    gondola_allowance: globalEmp.gondola_allowance,
                    laptop_allowance: globalEmp.laptop_allowance,
                    insurance_salary: globalEmp.insurance_salary,
                    bank_account: globalEmp.bank_account,
                    bank_account_name: globalEmp.bank_account_name,
                    bank_name: globalEmp.bank_name,
                    notes: globalEmp.notes
                };
            }

            if (emp.isDepartment || emp.is_department) {
                return { ...emp, isDepartment: true, is_department: true };
            }
            
            // 1. Phân bổ nhân sự: Kế thừa phân bổ từ kỳ cũ và cập nhật ngày cho kỳ mới
            let rawAllocations = copyFrom && emp.allocations?.[copyFrom]
                ? cloneData(emp.allocations[copyFrom])
                : (emp.allocations?.[selectedMonth] ? cloneData(emp.allocations[selectedMonth]) : []);
                
            if ((!rawAllocations || rawAllocations.length === 0) && emp.allocations) {
                const allocKeys = Object.keys(emp.allocations);
                if (allocKeys.length > 0) {
                    rawAllocations = cloneData(emp.allocations[allocKeys[allocKeys.length - 1]]);
                }
            }
            const periodAllocations = applyDefaultAllocations(rawAllocations || [], p);

            // 2. Ngày phép: Chỉ cộng thêm 1 phép cho những ai được tính phép từ kỳ trước
            let newLeaveBalance = emp.leave_balance;
            const isLeaveCalculated = emp.leave_balance !== 'N/A' && emp.leave_balance !== 'Không tính' && emp.leave_balance !== null && emp.leave_balance !== undefined;

            if (isLeaveCalculated) {
                if (isFromHistory && emp._leave_rolled_over) {
                    // Nếu là bản lịch sử cũ đã được cộng sẵn trước đây
                    newLeaveBalance = Number(emp.leave_balance) || 0;
                } else {
                    const usedLeavesInPrev = copyFrom ? getUsedLeaves(emp, copyFrom) : 0;
                    const prevBalance = Number(emp.leave_balance) || 0;
                    newLeaveBalance = prevBalance - usedLeavesInPrev + 1;
                }
            } else {
                newLeaveBalance = 'N/A';
            }

            return {
                ...emp,
                isDepartment: false,
                leave_balance: newLeaveBalance,
                attendance: { [p]: getDefaultAttendance(y, m) },
                allocations: periodAllocations.length > 0 ? { [p]: periodAllocations } : {}
            };
        });

        const newEmployeesCopy = cloneData(newEmployees);

        setDraftRecords(prev => {
            const next = { ...prev };
            if (selectedMonth && !historyRecords[selectedMonth] && employees.length > 0) {
                next[selectedMonth] = {
                    ...(next[selectedMonth] || {}),
                    timestamp: new Date().toISOString(),
                    globalStandardDays: next[selectedMonth]?.globalStandardDays || globalStandardDays,
                    employees: cloneData(employees)
                };
            }
            next[p] = {
                timestamp: new Date().toISOString(),
                globalStandardDays: stdDays,
                employees: newEmployeesCopy
            };
            return next;
        });

        setEmployees(newEmployeesCopy);
        setSelectedMonth(p);
        setYearMonth({ y, m });
        setDaysInMonthCount(new Date(y, m, 0).getDate());
        setGlobalStandardDays(stdDays);
        setExpandedPeriods(prev => prev.includes(p) ? prev : [...prev, p]);
        setCreatePeriodModal({ isOpen: false, periodName: '', copyFrom: '' });
    };

    const handleSaveDraft = async (monthId) => {
        const currentEmps = employees.map(e => calculateRow(e));
        const draftData = {
            timestamp: new Date().toISOString(),
            globalStandardDays,
            employees: cloneData(currentEmps)
        };
        
        setDraftRecords(prev => ({ ...prev, [monthId]: draftData }));
        
        // Save to DB
        try {
            const { error } = await supabase.from('salary_history').upsert([{
                month_id: `${monthId}-DRAFT`,
                timestamp: draftData.timestamp,
                global_standard_days: draftData.globalStandardDays,
                employees_data: currentEmps
            }], { onConflict: 'month_id' });
            if (error) throw error;
            setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: `Đã lưu nháp kỳ lương ${monthId} thành công!` });
        } catch (e) {
            console.error('Draft save error', e);
            setSystemModal({ isOpen: true, type: 'info', title: 'Cảnh báo', message: `Đã lưu nháp cục bộ nhưng lỗi khi đồng bộ lên server: ${e.message || 'Xem console'}` });
        }
    };

    useEffect(() => {
        if (!initialLoaded || skipDraftSyncRef.current) return;
        const drafts = getDraftPeriods();
        if (drafts.length > 0 && !drafts.includes(selectedMonth) && !historyRecords[selectedMonth]) {
            activatePeriod(drafts[0]);
            setExpandedPeriods(prev => prev.length > 0 ? prev : [drafts[0]]);
        }
    }, [historyRecords, draftRecords, initialLoaded, selectedMonth]);

    useEffect(() => {
        if (!initialLoaded) return;
        const timer = setTimeout(() => {
            try {
                localStorage.setItem('misa_draft_records', JSON.stringify(draftRecords));
            } catch (e) {}

            Object.entries(draftRecords).forEach(([monthId, draft]) => {
                upsertDraftRecordToDb(monthId, draft).catch(err => {
                    console.error('Error syncing salary draft to DB:', err);
                });
            });
        }, 500);
        return () => clearTimeout(timer);
    }, [draftRecords, initialLoaded]);

    useEffect(() => {
        const mapBaseEmployees = (data) => data.map(e => ({
            ...e,
            isDepartment: e.is_department,
            isCustomDept: e.is_custom_dept,
            leave_balance: e.leave_balance === -1 ? 'N/A' : (Number(e.leave_balance) || 0)
        }));

        const loadInitialData = async () => {
            const localHolidays = localStorage.getItem('misa_holidays');
            if (localHolidays) {
                try { setHolidays(JSON.parse(localHolidays)); } catch (e) {}
            }

            let historyMap = {};
            let draftMap = {};
            try {
                const savedDrafts = localStorage.getItem('misa_draft_records');
                if (savedDrafts) {
                    try { draftMap = JSON.parse(savedDrafts) || {}; } catch (e) {}
                }
            } catch (e) {}

            try {
                const { data, error } = await supabase
                    .from('salary_history')
                    .select('month_id, timestamp, global_standard_days, employees_data')
                    .order('timestamp', { ascending: false });
                if (error) throw error;
                if (data && data.length > 0) {
                    data.forEach(item => {
                        const recordData = normalizeSalaryHistoryRecord(item);
                        if (item.month_id.endsWith('-DRAFT')) {
                            const m = item.month_id.replace('-DRAFT', '');
                            // DB is the source of truth if available; local draft only rescues periods missing on DB.
                            draftMap[m] = recordData;
                        } else {
                            // History records are finalized and DB is source of truth, always overwrite
                            historyMap[item.month_id] = recordData;
                        }
                    });
                }
            } catch (err) {
                console.error("Error loading salary history from DB:", err);
            }

            setHistoryRecords(historyMap);
            setDraftRecords(draftMap);
            try {
                localStorage.setItem('misa_salary_history', JSON.stringify(historyMap));
                localStorage.setItem('misa_draft_records', JSON.stringify(draftMap));
            } catch (e) {}

            const draftKeys = Object.keys(draftMap).filter(m => !historyMap[m]);
            if (draftKeys.length > 0) {
                setIsDbStorage(true);
                const firstDraft = draftKeys.sort().reverse()[0];
                draftRecordsRef.current = draftMap;
                skipDraftSyncRef.current = true;
                setSelectedMonth(firstDraft);
                setExpandedPeriods([firstDraft]);
                const [yStr, mStr] = firstDraft.split('-');
                const y = parseInt(yStr, 10), m = parseInt(mStr, 10);
                const draft = draftMap[firstDraft];
                setYearMonth({ y, m });
                setDaysInMonthCount(new Date(y, m, 0).getDate());
                setGlobalStandardDays(draft?.globalStandardDays || calcStandardDays(y, m));
                setEmployees(draft?.employees?.length ? cloneData(draft.employees) : []);
                queueMicrotask(() => { skipDraftSyncRef.current = false; });
                setInitialLoaded(true);
                return;
            }

            try {
                const { data, error } = await supabase
                    .from('employees')
                    .select('*')
                    .order('order_index', { ascending: true });
                if (error) throw error;
                setIsDbStorage(true);
                if (data && data.length > 0) {
                    setEmployees(mapBaseEmployees(data));
                } else {
                    const localData = localStorage.getItem('misa_employees_base');
                    if (localData) {
                        try { setEmployees(JSON.parse(localData)); } catch (e) { setEmployees(INITIAL_DATA); }
                    } else {
                        setEmployees(INITIAL_DATA);
                    }
                }
            } catch (err) {
                console.warn('Fallback to LocalStorage for employees completely');
                setIsDbStorage(false);
                const localData = localStorage.getItem('misa_employees_base');
                if (localData) {
                    try { setEmployees(JSON.parse(localData)); } catch (e) { setEmployees(INITIAL_DATA); }
                } else {
                    setEmployees(INITIAL_DATA);
                }
            }
            skipDraftSyncRef.current = false;
            setInitialLoaded(true);
        };

        loadInitialData();
    }, []);

    useEffect(() => {
        if (!initialLoaded) return;

        const channel = supabase
            .channel('employee-salary-history-sync')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'salary_history' }, (payload) => {
                const row = payload.new || payload.old;
                const monthId = row?.month_id;
                if (!monthId) return;

                const isDraft = monthId.endsWith('-DRAFT');
                const period = isDraft ? monthId.replace('-DRAFT', '') : monthId;

                if (payload.eventType === 'DELETE') {
                    if (isDraft) {
                        setDraftRecords(prev => {
                            const next = { ...prev };
                            delete next[period];
                            return next;
                        });
                    } else {
                        setHistoryRecords(prev => {
                            const next = { ...prev };
                            delete next[period];
                            return next;
                        });
                    }
                    return;
                }

                const recordData = normalizeSalaryHistoryRecord(payload.new);
                if (isDraft) {
                    setDraftRecords(prev => {
                        const existing = prev[period];
                        if (existing?.timestamp && recordData.timestamp && new Date(existing.timestamp) >= new Date(recordData.timestamp)) {
                            return prev;
                        }
                        return { ...prev, [period]: recordData };
                    });

                    if (selectedMonthRef.current === period && !viewingHistoryId) {
                        skipDraftSyncRef.current = true;
                        setGlobalStandardDays(recordData.globalStandardDays || globalStandardDaysRef.current);
                        setEmployees(recordData.employees?.length ? cloneData(recordData.employees) : []);
                        queueMicrotask(() => { skipDraftSyncRef.current = false; });
                    }
                } else {
                    setHistoryRecords(prev => ({ ...prev, [period]: recordData }));
                    setDraftRecords(prev => {
                        if (!prev[period]) return prev;
                        const next = { ...prev };
                        delete next[period];
                        return next;
                    });
                }
            })
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [initialLoaded, viewingHistoryId]);

    useEffect(() => {
        if (!initialLoaded) return;

        const syncFromDb = () => {
            fetchSalaryHistoryFromDb().catch(err => {
                console.error('Error refreshing salary history from DB:', err);
            });
        };


        window.addEventListener('focus', syncFromDb);

        return () => {

            window.removeEventListener('focus', syncFromDb);
        };
    }, [initialLoaded, viewingHistoryId]);

    // Drafts are auto-synced to DB so other salary users see the same working period.

    useEffect(() => {
        if (!initialLoaded || skipDraftSyncRef.current || !selectedMonth || viewingHistoryId) return;
        persistPeriodToDraft(selectedMonth, employees, globalStandardDays);
    }, [employees, globalStandardDays, selectedMonth, initialLoaded, viewingHistoryId]);

    const handleAddEmployeeSubmit = () => {
        if (!newEmpData.name.trim()) return setSystemModal({isOpen: true, type: 'info', title: 'Lỗi', message: 'Vui lòng nhập tên nhân viên'});
        const dept = newEmpData.department === 'Khác...' ? newEmpData.customDepartment.trim().toUpperCase() : newEmpData.department;
        if (!dept) return setSystemModal({isOpen: true, type: 'info', title: 'Lỗi', message: 'Vui lòng nhập phòng ban'});

        const { y, m } = yearMonth;
        const newId = Date.now().toString();
        const empRow = {
            id: newId,
            name: newEmpData.name.trim(),
            basic_salary: Number(newEmpData.basic_salary) || 0,
            phone_allowance: Number(newEmpData.phone_allowance) || 0,
            parking_allowance: Number(newEmpData.parking_allowance) || 0,
            makeup_allowance: Number(newEmpData.makeup_allowance) || 0,
            gondola_allowance: Number(newEmpData.gondola_allowance) || 0,
            laptop_allowance: Number(newEmpData.laptop_allowance) || 0,
            insurance_salary: Number(newEmpData.insurance_salary) || 0,
            leave_balance: Number(newEmpData.leave_balance) || 0,
            advance: 0, other_deductions: 0, other_additions: 0, overtime_pay: 0, cash: 0, notes: '', bank_account: '', bank_account_name: '', bank_name: '',
            attendance: { [selectedMonth]: getDefaultAttendance(y, m) },
            isDepartment: false
        };

        const deptExists = employees.some(e => e.isDepartment && e.department === dept);
        let newEmployees = [...employees];
        
        if (!deptExists) {
            newEmployees.push({ id: newId + '_dept', department: dept, isDepartment: true, isCustomDept: !DEPARTMENTS.includes(dept) });
            newEmployees.push(empRow);
        } else {
            let insertIdx = newEmployees.length;
            let foundDept = false;
            for (let i = 0; i < newEmployees.length; i++) {
                if (newEmployees[i].isDepartment) {
                    if (newEmployees[i].department === dept) {
                        foundDept = true;
                    } else if (foundDept) {
                        insertIdx = i;
                        break;
                    }
                }
            }
            newEmployees.splice(insertIdx, 0, empRow);
        }
        
        setEmployees(newEmployees);
        setAddEmployeeModal({ isOpen: false });
        setNewEmpData({ name: '', department: dept, customDepartment: '', basic_salary: '', phone_allowance: '', parking_allowance: '', makeup_allowance: '', gondola_allowance: '', laptop_allowance: '', insurance_salary: '' });
        setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: 'Đã thêm nhân viên mới thành công!' }), 300);
    };

    const handleDeleteRow = (id) => {
        setSystemModal({
            isOpen: true,
            type: 'password',
            title: 'Xác nhận xóa nhân viên',
            message: `Nhân viên này sẽ chỉ bị xóa khỏi kỳ lương ${selectedMonth} hiện tại. Các kỳ lương khác KHÔNG bị ảnh hưởng.\nVui lòng nhập mật khẩu quản trị để xác nhận.`,
            onConfirm: async (pwd) => {
                if (pwd === currentUser?.password) {
                    // Only delete from current period's employees (not from DB base table)
                    const newEmps = employees.filter(e => e.id !== id);
                    setEmployees(newEmps);
                    // Also update draftRecords for this period immediately
                    setDraftRecords(prev => ({
                        ...prev,
                        [selectedMonth]: {
                            ...(prev[selectedMonth] || {}),
                            timestamp: new Date().toISOString(),
                            employees: JSON.parse(JSON.stringify(newEmps))
                        }
                    }));
                    // NOTE: We do NOT delete from the employees DB table anymore
                    // because that would affect the base data for creating new periods
                    setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: `Đã xóa nhân viên khỏi kỳ ${selectedMonth} thành công!` }), 300);
                    return true;
                } else {
                    return 'Sai mật khẩu!';
                }
            }
        });
    };

    const handleSaveMonth = () => {
        setSystemModal({
            isOpen: true,
            type: 'warning',
            title: 'Chốt bảng lương',
            message: `Bạn có chắc muốn chốt bảng lương tháng ${selectedMonth} không? Toàn bộ dữ liệu của kỳ này sẽ được lưu vào lịch sử.`,
            onConfirm: async () => {
                const finalPeriodName = selectedMonth;
                
                const [yStr, mStr] = selectedMonth.split('-');
                const y = parseInt(yStr), m = parseInt(mStr);
                const daysInMonth = new Date(y, m, 0).getDate();
                const evaluatedHolidays = [];
                for(let i=1; i<=daysInMonth; i++) {
                    if (getIsHoliday(i, selectedMonth, null)) evaluatedHolidays.push(i);
                }
                const newEmployeesState = employees.map(emp => {
                    if (emp.isDepartment) return emp;
                    return { ...emp };
                });

                const monthData = {
                    base_month: selectedMonth,
                    timestamp: new Date().toISOString(),
                    globalStandardDays,
                    holidays: evaluatedHolidays,
                    employees: newEmployeesState.map(e => calculateRow(e))
                };
                const newHistory = {
                    ...historyRecords,
                    [finalPeriodName]: monthData
                };
                setEmployees(newEmployeesState);
                setHistoryRecords(newHistory);
                setDraftRecords(prev => {
                    const next = { ...prev };
                    delete next[finalPeriodName];
                    try {
                        localStorage.setItem('misa_draft_records', JSON.stringify(next));
                    } catch (e) {}
                    return next;
                });
                setExpandedPeriods(prev => prev.filter(p => p !== finalPeriodName));
                localStorage.setItem('misa_salary_history', JSON.stringify(newHistory));
                
                try {
                    await supabase.from('salary_history').delete().eq('month_id', `${finalPeriodName}-DRAFT`);
                } catch (e) { console.error('Delete draft after close error', e); }

                try {
                    const { error } = await supabase.from('salary_history').upsert([{
                        month_id: finalPeriodName,
                        timestamp: monthData.timestamp,
                        global_standard_days: monthData.globalStandardDays,
                        employees_data: [...monthData.employees, { id: 'metadata_holidays', holidays: monthData.holidays, base_month: selectedMonth }]
                    }], { onConflict: 'month_id' });
                    if (error) throw error;
                } catch(e) { 
                    console.error('History save error', e.message || e); 
                    setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Lỗi', message: `Lỗi khi lưu bảng lương: ${e.message || 'Xem console'}` }), 300);
                    return false;
                }

                setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: `Đã lưu dữ liệu vào Lịch sử với tên: ${finalPeriodName}!` }), 300);
                return true;
            }
        });
    };
    const handleCreateSalaryTransaction = async () => {
        const { monthId, data, selectedProject } = salaryTxModal;
        if (!selectedProject) return setSystemModal({isOpen: true, type: 'info', title: 'Lỗi', message: 'Vui lòng chọn công trình mặc định'});

        const transactions = [];

        data.employees.forEach(emp => {
            if (emp.isDepartment) return;
            const salary = Number(emp.calculated?.total_actual_salary_8) || 0;
            if (salary <= 0) return;

            const allocs = emp.allocations?.[monthId];
            if (allocs && allocs.length > 0) {
                let sumRatio = 0;
                allocs.forEach(a => {
                    const amount = Math.round(salary * a.ratio / 100);
                    if (amount > 0) {
                        transactions.push({
                            project_name: a.projectName,
                            accounting_date: new Date().toISOString().split('T')[0],
                            code: '6421',
                            debit: amount,
                            note: `[CHI LƯƠNG] ${emp.name} - ${monthId}`,
                            created_by: currentUser.username
                        });
                    }
                    sumRatio += a.ratio;
                });
                if (sumRatio < 100) {
                    const unalloc = Math.round(salary * (100 - sumRatio) / 100);
                    if (unalloc > 0) {
                        transactions.push({
                            project_name: selectedProject,
                            accounting_date: new Date().toISOString().split('T')[0],
                            code: '6421',
                            debit: unalloc,
                            note: `[CHI LƯƠNG] ${emp.name} - ${monthId}`,
                            created_by: currentUser.username
                        });
                    }
                }
            } else {
                transactions.push({
                    project_name: selectedProject,
                    accounting_date: new Date().toISOString().split('T')[0],
                    code: '6421',
                    debit: salary,
                    note: `[CHI LƯƠNG] ${emp.name} - ${monthId}`,
                    created_by: currentUser.username
                });
            }
        });

        if (transactions.length === 0) {
            setSalaryTxModal({ isOpen: false, monthId: null, data: null, selectedProject: '' });
            return setSystemModal({ isOpen: true, type: 'info', title: 'Lỗi', message: 'Không có tiền lương để chi!' });
        }

        try {
            await supabase.from('transactions').insert(transactions);
            setSalaryTxModal({ isOpen: false, monthId: null, data: null, selectedProject: '' });
            setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: `Đã tạo ${transactions.length} phiếu chi lương thành công!` }), 300);
        } catch (e) {
            setSalaryTxModal({ isOpen: false, monthId: null, data: null, selectedProject: '' });
            setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Lỗi', message: 'Lỗi khi tạo phiếu chi!' }), 300);
        }
    };

    const handleCreatePaymentTransaction = async () => {
        const { empName, department, code, bhxhCode, corresponding_account, recipient, note, allocations, globalStandardDays, monthId, actualSalary, companyBhxh, otherAdditions, overtimePay = 0, otherAdditionsCode = '811', otherAdditionsAccount = '3341', overtimeCode = '6421', overtimeAccount = '3341' } = paymentModal;
        
        const isTechnical = department === 'KỸ THUẬT' || department === 'KỸ THUẬT GONDOLA';
        const stdDays = globalStandardDays || 26;
        
        let txsToInsert = [];
        const baseNote = note || `[HẠCH TOÁN LƯƠNG] ${empName} - Kỳ ${monthId}`;
        const finalRecipient = recipient || empName;

        const totalSalary = actualSalary;
        const totalOther = otherAdditions;
        const totalOvertime = overtimePay;
        const totalOverall = totalSalary + totalOther + totalOvertime;
        
        const validAllocs = allocations.filter(a => a.project_name);
        if (validAllocs.length === 0) return setSystemModal({isOpen: true, type: 'info', title: 'Lỗi', message: 'Vui lòng chọn ít nhất 1 công trình phân bổ!'});
        
        const totalRatio = validAllocs.reduce((sum, a) => sum + (Number(a.ratio) || 0), 0);
        const useRatio = !isTechnical && totalRatio > 0;

        if (validAllocs.length === 1 && !isTechnical) {
            if (totalSalary > 0) {
                txsToInsert.push({
                    project_name: validAllocs[0].project_name,
                    accounting_date: new Date().toISOString().split('T')[0],
                    code: code,
                    corresponding_account: corresponding_account,
                    recipient: finalRecipient,
                    debit: totalSalary,
                    note: baseNote,
                    created_by: currentUser.username
                });
            }
            if (totalOther > 0) {
                txsToInsert.push({
                    project_name: validAllocs[0].project_name,
                    accounting_date: new Date().toISOString().split('T')[0],
                    code: otherAdditionsCode,
                    corresponding_account: otherAdditionsAccount,
                    recipient: finalRecipient,
                    debit: totalOther,
                    note: `[CỘNG KHÁC] ${empName} - Kỳ ${monthId}`,
                    created_by: currentUser.username
                });
            }
            if (totalOvertime > 0) {
                txsToInsert.push({
                    project_name: validAllocs[0].project_name,
                    accounting_date: new Date().toISOString().split('T')[0],
                    code: overtimeCode,
                    corresponding_account: overtimeAccount,
                    recipient: finalRecipient,
                    debit: totalOvertime,
                    note: `[TĂNG CA] ${empName} - Kỳ ${monthId}`,
                    created_by: currentUser.username
                });
            }
            if (companyBhxh > 0) {
                txsToInsert.push({
                    project_name: validAllocs[0].project_name,
                    accounting_date: new Date().toISOString().split('T')[0],
                    code: bhxhCode || code,
                    corresponding_account: '3383',
                    recipient: finalRecipient,
                    debit: companyBhxh,
                    note: `[BHXH CTY ĐÓNG] ${empName} - Kỳ ${monthId}`,
                    created_by: currentUser.username
                });
            }
        } else if (useRatio) {
            for (const a of validAllocs) {
                const ratioVal = Number(a.ratio) || 0;
                if (ratioVal > 0) {
                    const salaryAlloc = Math.round((totalSalary * ratioVal) / 100);
                    const otherAlloc = Math.round((totalOther * ratioVal) / 100);
                    const ovrAlloc = Math.round((totalOvertime * ratioVal) / 100);
                    const bhxhAlloc = Math.round((companyBhxh * ratioVal) / 100);

                    if (salaryAlloc > 0) {
                        txsToInsert.push({
                            project_name: a.project_name,
                            accounting_date: new Date().toISOString().split('T')[0],
                            code: code,
                            corresponding_account: corresponding_account,
                            recipient: finalRecipient,
                            debit: salaryAlloc,
                            note: `${baseNote} (${ratioVal}%)`,
                            created_by: currentUser.username
                        });
                    }
                    if (otherAlloc > 0) {
                        txsToInsert.push({
                            project_name: a.project_name,
                            accounting_date: new Date().toISOString().split('T')[0],
                            code: otherAdditionsCode,
                            corresponding_account: otherAdditionsAccount,
                            recipient: finalRecipient,
                            debit: otherAlloc,
                            note: `[CỘNG KHÁC] ${empName} - Kỳ ${monthId} (${ratioVal}%)`,
                            created_by: currentUser.username
                        });
                    }
                    if (ovrAlloc > 0) {
                        txsToInsert.push({
                            project_name: a.project_name,
                            accounting_date: new Date().toISOString().split('T')[0],
                            code: overtimeCode,
                            corresponding_account: overtimeAccount,
                            recipient: finalRecipient,
                            debit: ovrAlloc,
                            note: `[TĂNG CA] ${empName} - Kỳ ${monthId} (${ratioVal}%)`,
                            created_by: currentUser.username
                        });
                    }
                    if (companyBhxh > 0 && bhxhAlloc > 0) {
                        txsToInsert.push({
                            project_name: a.project_name,
                            accounting_date: new Date().toISOString().split('T')[0],
                            code: bhxhCode || code,
                            corresponding_account: '3383',
                            recipient: finalRecipient,
                            debit: bhxhAlloc,
                            note: `[BHXH CTY ĐÓNG] ${empName} - Kỳ ${monthId} (${ratioVal}%)`,
                            created_by: currentUser.username
                        });
                    }
                }
            }
        } else {
            const missingDates = validAllocs.some(a => !a.from_date || !a.to_date);
            if (missingDates) return setSystemModal({isOpen: true, type: 'info', title: 'Lỗi', message: 'Vui lòng điền đầy đủ Từ ngày và Đến ngày cho các công trình!'});

            for (const a of validAllocs) {
                const from = new Date(a.from_date);
                const to = new Date(a.to_date);
                if (to < from) return setSystemModal({isOpen: true, type: 'info', title: 'Lỗi', message: 'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu!'});
                
                const diffTime = Math.abs(to - from);
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
                
                const salaryAlloc = Math.round((totalSalary / stdDays) * diffDays);
                const otherAlloc = Math.round((totalOther / stdDays) * diffDays);
                const ovrAlloc = Math.round((totalOvertime / stdDays) * diffDays);
                const bhxhAlloc = Math.round((companyBhxh / stdDays) * diffDays);

                if (salaryAlloc > 0) {
                    txsToInsert.push({
                        project_name: a.project_name,
                        accounting_date: new Date().toISOString().split('T')[0],
                        code: code,
                        corresponding_account: corresponding_account,
                        recipient: finalRecipient,
                        debit: salaryAlloc,
                        note: `${baseNote} (${diffDays} ngày)`,
                        created_by: currentUser.username
                    });
                }
                if (otherAlloc > 0) {
                    txsToInsert.push({
                        project_name: a.project_name,
                        accounting_date: new Date().toISOString().split('T')[0],
                        code: otherAdditionsCode,
                        corresponding_account: otherAdditionsAccount,
                        recipient: finalRecipient,
                        debit: otherAlloc,
                        note: `[CỘNG KHÁC] ${empName} - Kỳ ${monthId} (${diffDays} ngày)`,
                        created_by: currentUser.username
                    });
                }
                if (ovrAlloc > 0) {
                    txsToInsert.push({
                        project_name: a.project_name,
                        accounting_date: new Date().toISOString().split('T')[0],
                        code: overtimeCode,
                        corresponding_account: overtimeAccount,
                        recipient: finalRecipient,
                        debit: ovrAlloc,
                        note: `[TĂNG CA] ${empName} - Kỳ ${monthId} (${diffDays} ngày)`,
                        created_by: currentUser.username
                    });
                }
                if (companyBhxh > 0 && bhxhAlloc > 0) {
                    txsToInsert.push({
                        project_name: a.project_name,
                        accounting_date: new Date().toISOString().split('T')[0],
                        code: bhxhCode || code,
                        corresponding_account: '3383',
                        recipient: finalRecipient,
                        debit: bhxhAlloc,
                        note: `[BHXH CTY ĐÓNG] ${empName} - Kỳ ${monthId} (${diffDays} ngày)`,
                        created_by: currentUser.username
                    });
                }
            }
        }

        if (txsToInsert.length === 0) return setSystemModal({isOpen: true, type: 'info', title: 'Lỗi', message: 'Không có dữ liệu hợp lệ để tạo phiếu!'});
        
        try {
            await supabase.from('transactions').insert(txsToInsert);
            setAccountedTxs(prev => [...prev, ...txsToInsert.map(t => t.note)]);
            setPaymentModal({ isOpen: false, empId: null, empName: '', department: '', amount: 0, code: '6427', bhxhCode: '6427', corresponding_account: '3341', recipient: '', note: '', allocations: [{id: Date.now(), project_name: '', from_date: '', to_date: '', ratio: 0}], monthId: null, globalStandardDays: 26, actualSalary: 0, companyBhxh: 0, otherAdditions: 0, remaining: 0 });
            if (refreshData) refreshData();
            
            // Cập nhật local data
            if (monthId) {
                let updatedMonthData = null;
                setHistoryRecords(prev => {
                    const monthData = prev[monthId];
                    if (!monthData) return prev;
                    const newEmps = monthData.employees.map(emp => {
                        if (emp.id === paymentModal.empId) {
                            // Cập nhật số tiền cash (đã chi) - chỉ cộng nếu là chi tiền mặt/nh, nhưng giờ mình đang mặc định là accrued hoặc cash, tạm bỏ qua cash update phức tạp, cứ để 0
                            const totalAdded = corresponding_account !== '3341' && corresponding_account !== '3383' ? txsToInsert.reduce((sum, t) => sum + t.debit, 0) : 0;
                            return { ...emp, cash: (Number(emp.cash) || 0) + totalAdded };
                        }
                        return emp;
                    });
                    updatedMonthData = { ...monthData, employees: newEmps };
                    const newHistory = { ...prev, [monthId]: updatedMonthData };
                    localStorage.setItem('misa_salary_history', JSON.stringify(newHistory));
                    return newHistory;
                });
                
                if (updatedMonthData) {
                    const metadata = {
                        id: 'metadata_holidays',
                        holidays: updatedMonthData.holidays || [],
                        base_month: updatedMonthData.base_month || monthId
                    };
                    const { error } = await supabase.from('salary_history').update({ employees_data: [...updatedMonthData.employees, metadata] }).eq('month_id', monthId);
                    if (error) console.error('Error updating salary_history:', error);
                }
                
                fetchHistoryTransactions(monthId);
            }
            
            setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: `Đã tạo ${txsToInsert.length} phiếu chi thành công!` }), 300);
        } catch (e) {
            console.error(e);
            setPaymentModal({ isOpen: false, empId: null, empName: '', department: '', amount: 0, code: '6427', bhxhCode: '6427', corresponding_account: '3341', recipient: '', note: '', allocations: [{id: Date.now(), project_name: '', from_date: '', to_date: '', ratio: 0}], monthId: null, globalStandardDays: 26, actualSalary: 0, companyBhxh: 0, otherAdditions: 0, remaining: 0 });
            setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Lỗi', message: 'Lỗi khi tạo phiếu chi!' }), 300);
        }
    };

    const handleRevertHistory = (monthId) => {
        setSystemModal({
            isOpen: true,
            type: 'warning',
            title: 'Hoàn tác kỳ lương',
            message: `Bạn có chắc muốn HOÀN TÁC kỳ lương ${monthId} về trạng thái Nháp không? Dữ liệu lịch sử sẽ bị xóa nhưng bảng tính vẫn giữ nguyên.`,
            onConfirm: async () => {
                const newHistory = { ...historyRecords };
                delete newHistory[monthId];
                setHistoryRecords(newHistory);
                localStorage.setItem('misa_salary_history', JSON.stringify(newHistory));
                
                try {
                    await supabase.from('salary_history').delete().eq('month_id', monthId);
                } catch(e) { console.error('Delete history error', e); }

                setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: 'Đã hoàn tác thành công!' });
            }
        });
    };

    const handleDeleteHistory = (monthId) => {
        setSystemModal({
            isOpen: true,
            type: 'password',
            title: 'Xóa vĩnh viễn Lịch sử',
            message: `Vui lòng nhập mật khẩu quản trị để xóa vĩnh viễn bảng lương tháng ${monthId} (Bao gồm cả dữ liệu nháp, không thể khôi phục):`,
            onConfirm: async (pwd) => {
                if (pwd === 'admin') {
                    const newHistory = { ...historyRecords };
                    delete newHistory[monthId];
                    setHistoryRecords(newHistory);
                    localStorage.setItem('misa_salary_history', JSON.stringify(newHistory));
                    
                    const newEmployees = employees.map(emp => {
                        const updatedEmp = { ...emp };
                        if (updatedEmp.attendance) delete updatedEmp.attendance[monthId];
                        if (updatedEmp.allocations) delete updatedEmp.allocations[monthId];
                        return updatedEmp;
                    });
                    setEmployees(newEmployees);

                    try {
                        await supabase.from('salary_history').delete().eq('month_id', monthId);
                    } catch(e) { console.error('Delete history error', e); }

                    setTimeout(() => setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: 'Đã xóa thành công!' }), 300);
                    return true;
                } else {
                    return 'Sai mật khẩu!';
                }
            }
        });
    };

    const handleDeleteDraftPeriod = (monthId) => {
        setSystemModal({
            isOpen: true,
            type: 'warning',
            title: 'Xóa kỳ lương nháp',
            message: `Bạn có chắc muốn XÓA VĨNH VIỄN kỳ lương nháp ${monthId} không? Các kỳ lương khác KHÔNG bị ảnh hưởng.`,
            onConfirm: async () => {
                skipDraftSyncRef.current = true;
                setDraftRecords(prev => {
                    const next = { ...prev };
                    delete next[monthId];
                    try {
                        localStorage.setItem('misa_draft_records', JSON.stringify(next));
                    } catch (e) {}
                    return next;
                });
                setCreatedPeriods(prev => {
                    const next = prev.filter(m => m !== monthId);
                    localStorage.setItem('misa_created_periods', JSON.stringify(next));
                    return next;
                });
                // Delete from DB too
                try {
                    await supabase.from('salary_history').delete().eq('month_id', `${monthId}-DRAFT`);
                } catch(e) { console.error('Delete draft error', e); }
                if (selectedMonth === monthId) {
                    const remaining = getDraftPeriods().filter(m => m !== monthId);
                    setExpandedPeriods(prev => prev.filter(p => p !== monthId));
                    if (remaining.length > 0) {
                        activatePeriod(remaining[0], monthId);
                    } else {
                        setSelectedMonth('');
                        setEmployees([]);
                        skipDraftSyncRef.current = false;
                    }
                } else {
                    skipDraftSyncRef.current = false;
                }
                
                setSystemModal({ isOpen: true, type: 'info', title: 'Thành công', message: 'Đã xóa kỳ lương nháp thành công!' });
            }
        });
    };
    
    const fetchHistoryTransactions = async (monthId) => {
        if (historyTransactions[monthId]) return;
        try {
            const { data, error } = await supabase.from('transactions')
                .select('id, accounting_date, code, debit, credit, invoice_no, invoice_date, note, created_at')
                .ilike('note', `%[CHI LƯƠNG]%${monthId}%`)
                .order('created_at', { ascending: false })
                .limit(100);
            if (!error && data) {
                setHistoryTransactions(prev => ({ ...prev, [monthId]: data }));
            }
        } catch (e) {}
    };

    const handleViewHistory = (monthId) => {
        setViewingHistoryId(monthId);
        setSelectedMonth(monthId);
        fetchHistoryTransactions(monthId);
        setActiveTab('salary');
    };

    const handleChange = (id, field, value) => {
        // Only update the current period's employees (isolated)
        setEmployees(prev => prev.map(e => e.id === id ? { ...e, [field]: value } : e));
    };

    const handleToggleHoliday = (day) => {
        if (viewingHistoryId) return;
        setHolidays(prev => {
            const monthHolidays = prev[selectedMonth] || [];
            let newHolidays;
            if (monthHolidays.includes(day)) {
                newHolidays = monthHolidays.filter(d => d !== day);
            } else {
                newHolidays = [...monthHolidays, day];
            }
            const updated = { ...prev, [selectedMonth]: newHolidays };
            localStorage.setItem('misa_holidays', JSON.stringify(updated));
            return updated;
        });
    };

    const handleDepartmentChange = (id, value) => {
        if (value === 'Khác...') {
            setEmployees(employees.map(e => e.id === id ? { ...e, isCustomDept: true, department: '' } : e));
        } else {
            setEmployees(employees.map(e => e.id === id ? { ...e, isCustomDept: false, department: value } : e));
        }
    };

    const handleToggleAttendance = (empId, day) => {
        setEmployees(prev => {
            const newEmployees = prev.map(emp => {
                if (emp.id === empId) {
                    const [yStr, mStr] = selectedMonth.split('-');
                    const y = parseInt(yStr), m = parseInt(mStr);
                    const isSunday = new Date(y, m - 1, day).getDay() === 0;
                    const isHoliday = getIsHoliday(day);
                    
                    const defaultAtt = isHoliday || isSunday ? 0 : 1;
                    let currentAtt = emp.attendance?.[selectedMonth]?.[day] ?? defaultAtt;
                    if (isHoliday && currentAtt === 1) currentAtt = 0;
                    
                    let nextAtt = 1;
                    
                    if (isHoliday || isSunday) {
                        if (currentAtt === 1) nextAtt = 1.5;
                        else if (currentAtt === 1.5) nextAtt = 2;
                        else if (currentAtt === 2) nextAtt = 0.5;
                        else if (currentAtt === 0.5) nextAtt = 'P';
                        else if (currentAtt === 'P') nextAtt = 'P/2';
                        else if (currentAtt === 'P/2') nextAtt = 0;
                        else nextAtt = 1;
                    } else {
                        if (currentAtt === 1) nextAtt = 1.5;
                        else if (currentAtt === 1.5) nextAtt = 2;
                        else if (currentAtt === 2) nextAtt = 0.5;
                        else if (currentAtt === 0.5) nextAtt = 'P';
                        else if (currentAtt === 'P') nextAtt = 'P/2';
                        else if (currentAtt === 'P/2') nextAtt = 0;
                        else nextAtt = 1;
                    }

                    if (nextAtt === 'P' || nextAtt === 'P/2') {
                        let usedLeaves = 0;
                        const monthAtt = emp.attendance?.[selectedMonth] || {};
                        Object.entries(monthAtt).forEach(([d, val]) => {
                            if (d !== day.toString()) {
                                if (val === 'P') usedLeaves += 1;
                                else if (val === 'P/2') usedLeaves += 0.5;
                            }
                        });
                        
                        const leaveBalance = Number(emp.leave_balance) || 0;
                        
                        if (nextAtt === 'P') {
                            if (usedLeaves + 1 > leaveBalance) {
                                if (usedLeaves + 0.5 > leaveBalance) {
                                    nextAtt = 0;
                                } else {
                                    nextAtt = 'P/2';
                                }
                            }
                        } else if (nextAtt === 'P/2') {
                            if (usedLeaves + 0.5 > leaveBalance) {
                                nextAtt = 0;
                            }
                        }
                    }
                    
                    return {
                        ...emp,
                        attendance: {
                            ...emp.attendance,
                            [selectedMonth]: {
                                ...emp.attendance?.[selectedMonth],
                                [day]: nextAtt
                            }
                        }
                    };
                }
                return emp;
            });
            return newEmployees;
        });
    };

    const calculateRow = (emp, periodMonth = selectedMonth, stdDays = globalStandardDays) => {
        if (emp.isDepartment) return emp;

        const monthKey = (typeof periodMonth === 'string' && periodMonth.includes('-')) ? periodMonth : selectedMonth;
        const std = (typeof stdDays === 'number' && stdDays > 0) ? stdDays : globalStandardDays;
        const basic = Number(emp.basic_salary) || 0;
        const phone = Number(emp.phone_allowance) || 0;
        const parking = Number(emp.parking_allowance) || 0;
        const makeup = Number(emp.makeup_allowance) || 0;
        const gondola = Number(emp.gondola_allowance) || 0;
        const laptop = Number(emp.laptop_allowance) || 0;
        
        const total_income_5 = basic + phone + parking + makeup + gondola + laptop;
        
        const [yStr, mStr] = monthKey.split('-');
        const y = parseInt(yStr, 10), m = parseInt(mStr, 10);
        const daysInMonth = new Date(y, m, 0).getDate();
        let actual = 0;
        for (let i = 1; i <= daysInMonth; i++) {
            const isSunday = new Date(y, m - 1, i).getDay() === 0;
            const isHoliday = getIsHoliday(i, monthKey);
            const defaultAtt = isHoliday || isSunday ? 0 : 1;
            let attVal = emp.attendance?.[monthKey]?.[i] ?? defaultAtt;
            if (isHoliday && attVal === 1) attVal = 0;
            
            // Chỉ tính ngày công cho các ngày thường (không cộng tăng ca lễ / chủ nhật)
            if (!isSunday && !isHoliday) {
                actual += (attVal === 'P' ? 1 : attVal === 'P/2' ? 1 : (Number(attVal) || 0));
            }
        }
        
        const total_actual_salary_8_raw = (basic / std) * actual + phone + parking + makeup + gondola + laptop;
        const total_actual_salary_8 = Math.ceil(total_actual_salary_8_raw / 1000) * 1000;
        
        const ins_sal = Number(emp.insurance_salary) || 0;
        const dn_bhxh = Math.round(ins_sal * 0.17);
        const dn_bhyt = Math.round(ins_sal * 0.03);
        const dn_tnld = Math.round(ins_sal * 0.005);
        const dn_bhtn = Math.round(ins_sal * 0.01);
        const dn_total = dn_bhxh + dn_bhyt + dn_tnld + dn_bhtn;
        
        const nld_bhxh = Math.round(ins_sal * 0.08);
        const nld_bhyt = Math.round(ins_sal * 0.015);
        const nld_bhtn = Math.round(ins_sal * 0.01);
        const nld_total_9 = nld_bhxh + nld_bhyt + nld_bhtn;
        
        const adv = Number(emp.advance) || 0;
        const ded = Number(emp.other_deductions) || 0;
        const add = Number(emp.other_additions) || 0;
        const ovr = Number(emp.overtime_pay) || 0;
        
        const actual_receive = Math.round(total_actual_salary_8 - nld_total_9 - adv - ded + add + ovr);
        
        const cash = Number(emp.cash) || 0;
        const remaining = actual_receive - cash;
        
        return {
            ...emp,
            calculated: {
                total_income_5,
                actual_days: actual,
                total_actual_salary_8,
                dn_bhxh, dn_bhyt, dn_tnld, dn_bhtn, dn_total,
                nld_bhxh, nld_bhyt, nld_bhtn, nld_total_9,
                actual_receive,
                remaining
            }
        };
    };

    const getPeriodDisplayData = (periodId) => {
        const period = periodId || selectedMonth;
        const isActive = period === selectedMonth && !viewingHistoryId;
        const isHistoryView = viewingHistoryId === period;

        if (isHistoryView && historyRecords[period]) {
            const hist = historyRecords[period];
            const bm = hist.base_month || period;
            const [yy, mm] = bm.split('-').map(Number);
            const stdDays = hist.globalStandardDays || calcStandardDays(yy, mm);
            const emps = hist.employees || [];
            return {
                period,
                isActive: false,
                isReadOnly: true,
                calculatedEmployees: emps.map(e => calculateRow(e, bm, stdDays)),
                stdDays,
                ym: { y: yy, m: mm },
                daysInMonth: new Date(yy, mm, 0).getDate()
            };
        }

        if (isActive) {
            const displayEmployees = employees;
            return {
                period,
                isActive: true,
                isReadOnly: false,
                calculatedEmployees: displayEmployees.map(e => calculateRow(e, period, globalStandardDays)),
                stdDays: globalStandardDays,
                ym: yearMonth,
                daysInMonth: daysInMonthCount
            };
        }

        const draft = draftRecords[period];
        const [yy, mm] = period.split('-').map(Number);
        const stdDays = draft?.globalStandardDays || calcStandardDays(yy, mm);
        const emps = draft?.employees || [];
        return {
            period,
            isActive: false,
            isReadOnly: true,
            calculatedEmployees: emps.map(e => calculateRow(e, period, stdDays)),
            stdDays,
            ym: { y: yy, m: mm },
            daysInMonth: new Date(yy, mm, 0).getDate()
        };
    };

    const displayEmployees = viewingHistoryId && historyRecords[viewingHistoryId] ? historyRecords[viewingHistoryId].employees : employees;
    const calculatedEmployees = viewingHistoryId && historyRecords[viewingHistoryId] 
        ? displayEmployees.map(e => calculateRow(e, viewingHistoryId, historyRecords[viewingHistoryId].globalStandardDays))
        : displayEmployees.map(e => calculateRow(e));

    const totals = calculatedEmployees.reduce((acc, emp) => {
        if (emp.isDepartment) return acc;
        acc.basic_salary += Number(emp.basic_salary) || 0;
        acc.phone_allowance += Number(emp.phone_allowance) || 0;
        acc.parking_allowance += Number(emp.parking_allowance) || 0;
        acc.makeup_allowance += Number(emp.makeup_allowance) || 0;
        acc.gondola_allowance += Number(emp.gondola_allowance) || 0;
        acc.laptop_allowance += Number(emp.laptop_allowance) || 0;
        acc.total_income_5 += emp.calculated.total_income_5 || 0;
        acc.total_actual_salary_8 += emp.calculated.total_actual_salary_8 || 0;
        acc.insurance_salary += Number(emp.insurance_salary) || 0;
        
        acc.dn_bhxh += emp.calculated.dn_bhxh;
        acc.dn_bhyt += emp.calculated.dn_bhyt;
        acc.dn_tnld += emp.calculated.dn_tnld;
        acc.dn_bhtn += emp.calculated.dn_bhtn;
        acc.dn_total += emp.calculated.dn_total;
        
        acc.nld_bhxh += emp.calculated.nld_bhxh;
        acc.nld_bhyt += emp.calculated.nld_bhyt;
        acc.nld_bhtn += emp.calculated.nld_bhtn;
        acc.nld_total_9 += emp.calculated.nld_total_9;
        
        acc.advance += Number(emp.advance) || 0;
        acc.other_deductions += Number(emp.other_deductions) || 0;
        acc.other_additions += Number(emp.other_additions) || 0;
        acc.overtime_pay += Number(emp.overtime_pay) || 0;
        acc.actual_receive += emp.calculated.actual_receive;
        acc.cash += Number(emp.cash) || 0;
        acc.remaining += emp.calculated.remaining;
        return acc;
    }, {
        basic_salary: 0, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, gondola_allowance: 0, laptop_allowance: 0, total_income_5: 0,
        total_actual_salary_8: 0, insurance_salary: 0,
        dn_bhxh: 0, dn_bhyt: 0, dn_tnld: 0, dn_bhtn: 0, dn_total: 0,
        nld_bhxh: 0, nld_bhyt: 0, nld_bhtn: 0, nld_total_9: 0,
        advance: 0, other_deductions: 0, other_additions: 0, overtime_pay: 0, actual_receive: 0, cash: 0, remaining: 0
    });

    const fmt = (val) => val ? new Intl.NumberFormat('vi-VN').format(val) : '0';

    const exportExcel = () => {
        let html = `
            <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
            <head>
                <meta charset="utf-8">
                <style>
                    table { border-collapse: collapse; font-family: 'Times New Roman', Times, serif; font-size: 12pt; }
                    th, td { border: 1px solid #000; padding: 5px; }
                    th { background-color: #f2f2f2; text-align: center; font-weight: bold; }
                    .text-left { text-align: left; }
                    .text-center { text-align: center; }
                    .text-right { text-align: right; }
                    .department { background-color: #d9d9d9; font-weight: bold; text-align: left; }
                    .total-row { font-weight: bold; background-color: #ffffcc; }
                </style>
            </head>
            <body>
                <table>
                    <thead>
                        <tr>
                            <th rowspan="2">STT</th>
                            <th rowspan="2">HỌ VÀ TÊN</th>
                            <th rowspan="2">LƯƠNG CHÍNH<br/>(1)</th>
                            <th rowspan="2">ĐIỆN THOẠI<br/>(2)</th>
                            <th colspan="4">PHỤ CẤP</th>
                            <th rowspan="2">TỔNG THU NHẬP<br/>(5)=(1)+(2)+(3)+(4)</th>
                            <th rowspan="2">NGÀY CÔNG THỰC TẾ<br/>(6)</th>
                            <th rowspan="2">CÔNG CHUẨN<br/>(7)</th>
                            <th rowspan="2">TỔNG LƯƠNG THỰC TẾ<br/>(8)</th>
                            <th rowspan="2">LƯƠNG ĐÓNG BHXH</th>
                            <th colspan="5">CÁC KHOẢN PHÍ TÍNH VÀO CHI PHÍ DN</th>
                            <th colspan="4">CÁC KHOẢN TRÍCH TRỪ VÀO LƯƠNG NLĐ</th>
                            <th rowspan="2">TẠM ỨNG<br/>(10)</th>
                            <th rowspan="2">TRỪ KHÁC<br/>(11)</th>
                            <th rowspan="2">CỘNG KHÁC<br/>(12)</th>
                            <th rowspan="2">TĂNG CA<br/>(13)</th>
                            <th rowspan="2">THỰC LÃNH<br/>(8)-(9)-(10)-(11)+(12)+(13)</th>
                            <th rowspan="2">CHI TIỀN MẶT</th>
                            <th rowspan="2">CÒN LẠI</th>
                            <th rowspan="2">GHI CHÚ</th>
                            <th rowspan="2">STK</th>
                            <th rowspan="2">TÊN CHỦ TK</th>
                            <th rowspan="2">NGÂN HÀNG</th>
                        </tr>
                        <tr>
                            <th>GIỮ XE (3)</th>
                            <th>SON PHẤN (4)</th>
                            <th>TRỌ (5)</th>
                            <th>LAPTOP</th>
                            <th>BHXH 17%</th>
                            <th>BHYT 3%</th>
                            <th>TNLĐ, BNN 0.5%</th>
                            <th>BHTN 1%</th>
                            <th>CỘNG</th>
                            <th>BHXH 8%</th>
                            <th>BHYT 1.5%</th>
                            <th>BHTN 1%</th>
                            <th>TRỪ VÀO LƯƠNG NLĐ (9)</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        let stt = 0;
        calculatedEmployees.forEach(emp => {
            if (emp.isDepartment) {
                html += `<tr><td colspan="34" class="department">${emp.isCustomDept ? emp.department : emp.department}</td></tr>`;
            } else {
                stt++;
                html += `
                    <tr>
                        <td class="text-center">${stt}</td>
                        <td class="text-left">${emp.name || ''}</td>
                        <td class="text-right">${fmt(emp.basic_salary)}</td>
                        <td class="text-right">${fmt(emp.phone_allowance)}</td>
                        <td class="text-right">${fmt(emp.parking_allowance)}</td>
                        <td class="text-right">${fmt(emp.makeup_allowance)}</td>
                        <td class="text-right">${fmt(emp.gondola_allowance)}</td>
                        <td class="text-right">${fmt(emp.laptop_allowance)}</td>
                        <td class="text-right">${fmt(emp.calculated.total_income_5)}</td>
                        <td class="text-center">${fmt(emp.calculated.actual_days)}</td>
                        <td class="text-center">${fmt(globalStandardDays)}</td>
                        <td class="text-right">${fmt(emp.calculated.total_actual_salary_8)}</td>
                        <td class="text-right">${fmt(emp.insurance_salary)}</td>
                        <td class="text-right">${fmt(emp.calculated.dn_bhxh)}</td>
                        <td class="text-right">${fmt(emp.calculated.dn_bhyt)}</td>
                        <td class="text-right">${fmt(emp.calculated.dn_tnld)}</td>
                        <td class="text-right">${fmt(emp.calculated.dn_bhtn)}</td>
                        <td class="text-right">${fmt(emp.calculated.dn_total)}</td>
                        <td class="text-right">${fmt(emp.calculated.nld_bhxh)}</td>
                        <td class="text-right">${fmt(emp.calculated.nld_bhyt)}</td>
                        <td class="text-right">${fmt(emp.calculated.nld_bhtn)}</td>
                        <td class="text-right">${fmt(emp.calculated.nld_total_9)}</td>
                        <td class="text-right">${fmt(emp.advance)}</td>
                        <td class="text-right">${fmt(emp.other_deductions)}</td>
                        <td class="text-right">${fmt(emp.other_additions)}</td>
                        <td class="text-right">${fmt(emp.overtime_pay)}</td>
                        <td class="text-right">${fmt(emp.calculated.actual_receive)}</td>
                        <td class="text-right">${fmt(emp.cash)}</td>
                        <td class="text-right">${fmt(emp.calculated.remaining)}</td>
                        <td class="text-left">${emp.notes || ''}</td>
                        <td class="text-left" style="mso-number-format:'\\@'">${emp.bank_account || ''}</td>
                        <td class="text-left">${emp.bank_account_name || ''}</td>
                        <td class="text-left">${emp.bank_name || ''}</td>
                    </tr>
                `;
            }
        });

        html += `
            <tr class="total-row">
                <td colspan="2" class="text-center">TỔNG CỘNG</td>
                <td class="text-right">${fmt(totals.basic_salary)}</td>
                <td class="text-right">${fmt(totals.phone_allowance)}</td>
                <td class="text-right">${fmt(totals.parking_allowance)}</td>
                <td class="text-right">${fmt(totals.makeup_allowance)}</td>
                <td class="text-right">${fmt(totals.gondola_allowance)}</td>
                <td class="text-right">${fmt(totals.laptop_allowance)}</td>
                <td class="text-right">${fmt(totals.total_income_5)}</td>
                <td></td>
                <td></td>
                <td class="text-right">${fmt(totals.total_actual_salary_8)}</td>
                <td class="text-right">${fmt(totals.insurance_salary)}</td>
                <td class="text-right">${fmt(totals.dn_bhxh)}</td>
                <td class="text-right">${fmt(totals.dn_bhyt)}</td>
                <td class="text-right">${fmt(totals.dn_tnld)}</td>
                <td class="text-right">${fmt(totals.dn_bhtn)}</td>
                <td class="text-right">${fmt(totals.dn_total)}</td>
                <td class="text-right">${fmt(totals.nld_bhxh)}</td>
                <td class="text-right">${fmt(totals.nld_bhyt)}</td>
                <td class="text-right">${fmt(totals.nld_bhtn)}</td>
                <td class="text-right">${fmt(totals.nld_total_9)}</td>
                <td class="text-right">${fmt(totals.advance)}</td>
                <td class="text-right">${fmt(totals.other_deductions)}</td>
                <td class="text-right">${fmt(totals.other_additions)}</td>
                <td class="text-right">${fmt(totals.overtime_pay)}</td>
                <td class="text-right">${fmt(totals.actual_receive)}</td>
                <td class="text-right">${fmt(totals.cash)}</td>
                <td class="text-right">${fmt(totals.remaining)}</td>
                <td colspan="4"></td>
            </tr>
        `;

        html += '</tbody></table></body></html>';
        
        const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = `Bang_Luong_NV_${selectedMonth}.xls`;
        link.href = url;
        link.click();
    };

    const renderTableContent = (forceTab, periodId) => {
        const tabToRender = typeof forceTab === 'string' ? forceTab : activeTab;
        const ctx = getPeriodDisplayData(periodId);
        const {
            period,
            isActive,
            isReadOnly,
            calculatedEmployees: periodCalculatedEmployees,
            stdDays: periodStdDays,
            ym: periodYm,
            daysInMonth: periodDaysInMonth
        } = ctx;
        const tableReadOnly = isReadOnly || !!viewingHistoryId;
        const periodTotals = periodCalculatedEmployees.reduce((acc, emp) => {
            if (emp.isDepartment) return acc;
            acc.basic_salary += Number(emp.basic_salary) || 0;
            acc.phone_allowance += Number(emp.phone_allowance) || 0;
            acc.parking_allowance += Number(emp.parking_allowance) || 0;
            acc.makeup_allowance += Number(emp.makeup_allowance) || 0;
            acc.gondola_allowance += Number(emp.gondola_allowance) || 0;
            acc.laptop_allowance += Number(emp.laptop_allowance) || 0;
            acc.total_income_5 += emp.calculated?.total_income_5 || 0;
            acc.total_actual_salary_8 += emp.calculated?.total_actual_salary_8 || 0;
            acc.insurance_salary += Number(emp.insurance_salary) || 0;
            acc.dn_bhxh += emp.calculated?.dn_bhxh || 0;
            acc.dn_bhyt += emp.calculated?.dn_bhyt || 0;
            acc.dn_tnld += emp.calculated?.dn_tnld || 0;
            acc.dn_bhtn += emp.calculated?.dn_bhtn || 0;
            acc.dn_total += emp.calculated?.dn_total || 0;
            acc.nld_bhxh += emp.calculated?.nld_bhxh || 0;
            acc.nld_bhyt += emp.calculated?.nld_bhyt || 0;
            acc.nld_bhtn += emp.calculated?.nld_bhtn || 0;
            acc.nld_total_9 += emp.calculated?.nld_total_9 || 0;
            acc.advance += Number(emp.advance) || 0;
            acc.other_deductions += Number(emp.other_deductions) || 0;
            acc.other_additions += Number(emp.other_additions) || 0;
            acc.overtime_pay += Number(emp.overtime_pay) || 0;
            acc.actual_receive += emp.calculated?.actual_receive || 0;
            acc.cash += Number(emp.cash) || 0;
            acc.remaining += emp.calculated?.remaining || 0;
            return acc;
        }, {
            basic_salary: 0, phone_allowance: 0, parking_allowance: 0, makeup_allowance: 0, gondola_allowance: 0, laptop_allowance: 0, total_income_5: 0,
            total_actual_salary_8: 0, insurance_salary: 0,
            dn_bhxh: 0, dn_bhyt: 0, dn_tnld: 0, dn_bhtn: 0, dn_total: 0,
            nld_bhxh: 0, nld_bhyt: 0, nld_bhtn: 0, nld_total_9: 0,
            advance: 0, other_deductions: 0, other_additions: 0, overtime_pay: 0, actual_receive: 0, cash: 0, remaining: 0
        });
        let localStt = 0;
        return (
<div className={`overflow-x-auto custom-scrollbar`} style={{ maxHeight: 'calc(100vh - 200px)' }}>
        {tabToRender === 'salary' ? (
    <table id={`salary-table-${period}`} className={`w-full text-xs border-collapse whitespace-nowrap min-w-max ${tableReadOnly ? 'pointer-events-none' : ''}`}>
        <thead className="bg-slate-100 sticky top-0 z-30 shadow-sm">
            <tr>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-10">STT</th>
                <th rowSpan="2" className="border border-slate-300 p-2 text-center font-bold text-slate-700 min-w-[150px] sticky left-0 z-40 bg-slate-100">HỌ VÀ TÊN</th>
                <th rowSpan="2" onClick={toggleCoreOpen} title={coreOpen ? 'Bấm để thu gọn Lương chính, Điện thoại, Phụ cấp' : 'Bấm để mở rộng Lương chính, Điện thoại, Phụ cấp'} className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24 cursor-pointer select-none hover:bg-slate-200">{coreOpen ? '◂' : '▸'} TỔNG THU NHẬP<br/><span className="text-[10px] text-slate-500">(5)</span></th>
                {coreOpen && (<>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24">LƯƠNG CHÍNH<br/><span className="text-[10px] text-slate-500">(1)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-20">ĐIỆN THOẠI<br/><span className="text-[10px] text-slate-500">(2)</span></th>
                {allowOpen ? (
                    <th colSpan="4" onClick={toggleAllowOpen} title="Bấm để thu gọn" className="border border-slate-300 p-1 text-center font-bold text-slate-700 cursor-pointer select-none hover:bg-slate-200 print:cursor-default">▾ PHỤ CẤP</th>
                ) : (
                    <th rowSpan="2" onClick={toggleAllowOpen} title="Bấm để mở rộng (Giữ xe, Son phấn, Trọ, Laptop)" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-20 cursor-pointer select-none hover:bg-slate-200">▸ PHỤ CẤP<br/><span className="text-[10px] text-slate-500">(3+4+5+LT)</span></th>
                )}
                </>)}
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 bg-amber-50 w-16">NC<br/>THỰC TẾ<br/><span className="text-[10px] text-slate-500">(6)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24">TỔNG LƯƠNG<br/>THỰC TẾ<br/><span className="text-[10px] text-slate-500">(8)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 bg-blue-50 w-24">LƯƠNG ĐÓNG<br/>BHXH</th>
                {dnOpen ? (
                    <th colSpan="5" onClick={toggleDnOpen} title="Bấm để thu gọn" className="border border-slate-300 p-1 text-center font-bold text-slate-700 cursor-pointer select-none hover:bg-slate-200">▾ CÁC KHOẢN PHÍ TÍNH VÀO CHI PHÍ DN</th>
                ) : (
                    <th rowSpan="2" onClick={toggleDnOpen} title="Bấm để mở rộng các khoản phí DN" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24 cursor-pointer select-none hover:bg-slate-200">▸ PHÍ DN<br/><span className="text-[10px] text-slate-500">(CỘNG)</span></th>
                )}
                {nldOpen ? (
                    <th colSpan="4" onClick={toggleNldOpen} title="Bấm để thu gọn" className="border border-slate-300 p-1 text-center font-bold text-slate-700 cursor-pointer select-none hover:bg-slate-200">▾ CÁC KHOẢN TRÍCH TRỪ VÀO LƯƠNG NLĐ</th>
                ) : (
                    <th rowSpan="2" onClick={toggleNldOpen} title="Bấm để mở rộng các khoản trích trừ NLĐ" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24 cursor-pointer select-none hover:bg-slate-200">▸ TRỪ LƯƠNG NLĐ<br/><span className="text-[10px] text-slate-500">(9)</span></th>
                )}
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 bg-emerald-50 w-20">TẠM ỨNG<br/><span className="text-[10px] text-slate-500">(10)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 bg-emerald-50 w-20">TRỪ KHÁC<br/><span className="text-[10px] text-slate-500">(11)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 bg-emerald-50 w-20">CỘNG KHÁC<br/><span className="text-[10px] text-slate-500">(12)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 bg-amber-50 w-20">TĂNG CA<br/><span className="text-[10px] text-slate-500">(13)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24">THỰC LÃNH<br/><span className="text-[10px] text-slate-500">(8)-(9)-(10)-(11)+(12)+(13)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24">CHI TIỀN MẶT</th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24">CÒN LẠI</th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 min-w-[150px]">GHI CHÚ</th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-28">STK</th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-32">TÊN CHỦ TK</th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 w-24">NGÂN HÀNG</th>
                <th rowSpan="2" className="border border-slate-300 p-1 text-center font-bold text-slate-700 print:hidden w-24">THAO TÁC</th>
            </tr>
            <tr>
                {coreOpen && allowOpen && (<>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">GIỮ XE (3)</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">SON PHẤN (4)</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">TRỌ (5)</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">LAPTOP</th>
                </>)}
                
                {dnOpen && (<>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">BHXH 17%</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">BHYT 3%</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">TNLĐ, BNN 0.5%</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">BHTN 1%</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-20">CỘNG</th>
                </>)}
                
                {nldOpen && (<>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">BHXH 8%</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">BHYT 1.5%</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-16">BHTN 1%</th>
                <th className="border border-slate-300 p-1 text-center text-[10px] font-bold text-slate-600 w-20">TRỪ VÀO LƯƠNG NLĐ (9)</th>
                </>)}
            </tr>
        </thead>
        <tbody>
            {periodCalculatedEmployees.map((emp) => {
                if (emp.isDepartment) {
                    return (
                        <tr key={emp.id} className="bg-slate-200/80 font-bold hover:bg-slate-300 transition-colors">
                            <td className="border border-slate-300 p-1 text-center"></td>
                            <td className="border border-slate-300 p-1 sticky left-[48px] md:left-[48px] z-20 bg-slate-200/80">
                                {emp.isCustomDept ? (
                                    <input 
                                        type="text" 
                                        value={emp.department || ''} 
                                        onChange={(e) => handleChange(emp.id, 'department', e.target.value)}
                                        className="w-full bg-white border border-slate-300 rounded px-2 py-1 outline-none font-bold text-slate-800 uppercase focus:border-blue-500"
                                        placeholder="Nhập tên phòng ban..."
                                        autoFocus
                                    />
                                ) : (
                                    <select 
                                        value={DEPARTMENTS.includes(emp.department) ? emp.department : 'Khác...'} 
                                        onChange={(e) => handleDepartmentChange(emp.id, e.target.value)}
                                        className="w-full bg-transparent outline-none font-bold text-slate-800 uppercase cursor-pointer"
                                    >
                                        {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
                                    </select>
                                )}
                            </td>
                            {(() => {
                                // Cột "Công chuẩn" đã bỏ: hiển thị công chuẩn trên dòng phòng ban (ô NC thực tế)
                                const totalCols = SALARY_COLUMNS.filter(c => isColVisible(c.key)).length - 1 - (!coreOpen ? 6 : (allowOpen ? 0 : 3)) - (dnOpen ? 0 : 4) - (nldOpen ? 0 : 3);
                                const beforeNc = 1 + (coreOpen ? 2 + (allowOpen ? 4 : 1) : 0);
                                return (<>
                                    <td colSpan={beforeNc} className="border border-slate-300"></td>
                                    <td className="border border-slate-300 p-1 px-2 text-center font-bold text-amber-700 bg-amber-50/50 whitespace-nowrap" title="Công chuẩn của kỳ lương">Chuẩn: {periodStdDays}</td>
                                    <td colSpan={Math.max(1, totalCols - beforeNc - 1)} className="border border-slate-300"></td>
                                </>);
                            })()}
                            <td className="border border-slate-300 p-1 text-center print:hidden pointer-events-auto">
                                {isActive && !viewingHistoryId && (
                                    <div className="flex items-center justify-center gap-1">
                                        <button onClick={() => handleDeleteRow(emp.id)} className="text-red-500 hover:bg-red-100 p-1 rounded transition" title="Xóa phòng ban"><Trash2 size={14}/></button>
                                    </div>
                                )}
                            </td>
                        </tr>
                    );
                }

                localStt++;

                return (
                    <tr key={emp.id} className="hover:bg-blue-50/50 transition-colors group">
                        <td className="border border-slate-300 p-1 text-center text-slate-500">{localStt}</td>
                        <td className="border border-slate-300 p-0 sticky left-0 z-20 bg-white group-hover:bg-blue-50/50">
                            <input type="text" value={emp.name || ''} onChange={(e) => handleChange(emp.id, 'name', e.target.value)} className="w-full h-full p-1 px-2 outline-none bg-transparent" placeholder="Tên nhân viên..." />
                        </td>
                        <td className="border border-slate-300 p-1 px-2 text-right font-bold bg-slate-50 text-slate-700">{formatCurrency(emp.calculated.total_income_5).replace('₫', '')}</td>
                        {coreOpen && (<>
                        <td className="border border-slate-300 p-0">
                            <NumberInput value={emp.basic_salary} onChange={(val) => handleChange(emp.id, 'basic_salary', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right" />
                        </td>
                        <td className="border border-slate-300 p-0">
                            <NumberInput value={emp.phone_allowance} onChange={(val) => handleChange(emp.id, 'phone_allowance', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right" />
                        </td>
                        {allowOpen ? (<>
                        <td className="border border-slate-300 p-0">
                            <NumberInput value={emp.parking_allowance} onChange={(val) => handleChange(emp.id, 'parking_allowance', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right" />
                        </td>
                        <td className="border border-slate-300 p-0">
                            <NumberInput value={emp.makeup_allowance} onChange={(val) => handleChange(emp.id, 'makeup_allowance', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right" />
                        </td>
                        <td className="border border-slate-300 p-0">
                            <NumberInput value={emp.gondola_allowance} onChange={(val) => handleChange(emp.id, 'gondola_allowance', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right" />
                        </td>
                        <td className="border border-slate-300 p-0">
                            <NumberInput value={emp.laptop_allowance} onChange={(val) => handleChange(emp.id, 'laptop_allowance', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right" />
                        </td>
                        </>) : (
                            <td className="border border-slate-300 p-1 px-2 text-right text-slate-700 cursor-pointer" onClick={toggleAllowOpen} title="Tổng phụ cấp: giữ xe + son phấn + trọ + laptop">{formatCurrency(allowSum(emp)).replace('₫', '')}</td>
                        )}
                        </>)}
                        
                        <td className="border border-slate-300 p-1 px-2 text-center font-bold text-amber-700 bg-amber-50/50 cursor-pointer hover:bg-amber-100 transition" onClick={() => setActiveTab('attendance')}>
                            {emp.calculated.actual_days}
                        </td>
                        
                        <td className="border border-slate-300 p-1 px-2 text-right font-bold text-slate-700">{formatCurrency(emp.calculated.total_actual_salary_8).replace('₫', '')}</td>
                        
                        <td className="border border-slate-300 p-0 bg-blue-50/50">
                            <NumberInput value={emp.insurance_salary} onChange={(val) => handleChange(emp.id, 'insurance_salary', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right font-bold text-blue-700" />
                        </td>
                        
                        {dnOpen && (<>
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] text-slate-500">{formatCurrency(emp.calculated.dn_bhxh).replace('₫', '')}</td>
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] text-slate-500">{formatCurrency(emp.calculated.dn_bhyt).replace('₫', '')}</td>
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] text-slate-500">{formatCurrency(emp.calculated.dn_tnld).replace('₫', '')}</td>
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] text-slate-500">{formatCurrency(emp.calculated.dn_bhtn).replace('₫', '')}</td>
                        </>)}
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] font-bold text-slate-700">{formatCurrency(emp.calculated.dn_total).replace('₫', '')}</td>
                        
                        {nldOpen && (<>
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] text-red-500">{formatCurrency(emp.calculated.nld_bhxh).replace('₫', '')}</td>
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] text-red-500">{formatCurrency(emp.calculated.nld_bhyt).replace('₫', '')}</td>
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] text-red-500">{formatCurrency(emp.calculated.nld_bhtn).replace('₫', '')}</td>
                        </>)}
                        <td className="border border-slate-300 p-1 px-2 text-right text-[10px] font-bold bg-slate-50 text-red-600">{formatCurrency(emp.calculated.nld_total_9).replace('₫', '')}</td>
                        
                        <td className="border border-slate-300 p-0 bg-emerald-50/50">
                            <NumberInput value={emp.advance} onChange={(val) => handleChange(emp.id, 'advance', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right text-red-600" />
                        </td>
                        <td className="border border-slate-300 p-0 bg-red-50/10">
                            <NumberInput value={emp.other_deductions} onChange={(val) => handleChange(emp.id, 'other_deductions', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right font-bold text-red-600" />
                        </td>
                        <td className="border border-slate-300 p-0 bg-emerald-50/50">
                            <NumberInput value={emp.other_additions} onChange={(val) => handleChange(emp.id, 'other_additions', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right text-emerald-700" />
                        </td>
                        <td className="border border-slate-300 p-0 bg-amber-50/50">
                            <NumberInput value={emp.overtime_pay} onChange={(val) => handleChange(emp.id, 'overtime_pay', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right font-bold text-amber-700" />
                        </td>
                        
                        <td className="border border-slate-300 p-1 px-2 text-right font-black text-blue-700 text-sm">{formatCurrency(emp.calculated.actual_receive).replace('₫', '')}</td>
                        
                        <td className="border border-slate-300 p-0">
                            <NumberInput value={emp.cash} onChange={(val) => handleChange(emp.id, 'cash', val)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-right" />
                        </td>
                        
                        <td className="border border-slate-300 p-1 px-2 text-right font-bold text-slate-700">{formatCurrency(emp.calculated.remaining).replace('₫', '')}</td>
                        
                        <td className="border border-slate-300 p-0">
                            <input type="text" value={emp.notes || ''} onChange={(e) => handleChange(emp.id, 'notes', e.target.value)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-[10px]" />
                        </td>
                        <td className="border border-slate-300 p-0">
                            <input type="text" value={emp.bank_account || ''} onChange={(e) => handleChange(emp.id, 'bank_account', e.target.value)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-[10px]" />
                        </td>
                        <td className="border border-slate-300 p-0">
                            <input type="text" value={emp.bank_account_name || ''} onChange={(e) => handleChange(emp.id, 'bank_account_name', e.target.value)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-[10px] uppercase" />
                        </td>
                        <td className="border border-slate-300 p-0">
                            <input type="text" value={emp.bank_name || ''} onChange={(e) => handleChange(emp.id, 'bank_name', e.target.value)} className="w-full h-full p-1 px-2 outline-none bg-transparent text-[10px] uppercase" />
                        </td>
                        <td className="border border-slate-300 p-1 text-center print:hidden pointer-events-auto">
                            <div className="flex items-center justify-center gap-1">
                                {isActive && !viewingHistoryId ? (
                                    <button onClick={() => handleDeleteRow(emp.id)} className="text-red-500 hover:bg-red-100 p-1 rounded transition" title="Xóa nhân viên"><Trash2 size={14}/></button>
                                ) : (
                                    emp.calculated?.remaining > 0 ? (
                                        accountedTxs.some(note => note && note.includes(`[CHI LƯƠNG] ${emp.name} - Kỳ ${viewingHistoryId}`)) ? (
                                            <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-1 rounded whitespace-nowrap border border-slate-200 cursor-not-allowed" title="Đã hạch toán">Đã hạch toán</span>
                                        ) : (
                                            <button 
                                                onClick={() => {
                                                    const targetPeriod = viewingHistoryId || period;
                                                    const existingAllocs = emp.allocations?.[targetPeriod] || [];
                                                    const initialAllocs = existingAllocs.length > 0
                                                        ? existingAllocs.map((alloc, idx) => ({
                                                            id: alloc.id || (Date.now() + idx),
                                                            project_name: alloc.projectName || alloc.project_name || '',
                                                            from_date: alloc.from_date || '',
                                                            to_date: alloc.to_date || '',
                                                            ratio: alloc.ratio || 0
                                                        }))
                                                        : [{ id: Date.now(), project_name: projects?.[0]?.name || '', from_date: '', to_date: '', ratio: 0 }];
                                                    
                                                    setPaymentModal({ 
                                                        isOpen: true, 
                                                        empId: emp.id, 
                                                        empName: emp.name, 
                                                        department: emp.department, 
                                                        amount: emp.calculated.remaining, 
                                                        actualSalary: emp.calculated.total_actual_salary_8 || 0,
                                                        companyBhxh: emp.calculated.dn_total || 0,
                                                        otherAdditions: Number(emp.other_additions) || 0,
                                                        overtimePay: Number(emp.overtime_pay) || 0,
                                                        remaining: emp.calculated.remaining || 0,
                                                        code: '6421', 
                                                        corresponding_account: '1111', 
                                                        otherAdditionsCode: '811',
                                                        otherAdditionsAccount: '1111',
                                                        overtimeCode: '6421',
                                                        overtimeAccount: '1111',
                                                        recipient: emp.name, 
                                                        note: `[CHI LƯƠNG] ${emp.name} - Kỳ ${targetPeriod}`, 
                                                        allocations: initialAllocs, 
                                                        monthId: targetPeriod,
                                                        globalStandardDays: (viewingHistoryId ? historyRecords[viewingHistoryId]?.globalStandardDays : globalStandardDays) || 26 
                                                    });
                                                }}
                                                className="bg-emerald-100 hover:bg-emerald-200 text-emerald-700 font-bold px-2 py-1 rounded text-xs transition whitespace-nowrap"
                                            >
                                                Hạch toán
                                            </button>
                                        )
                                    ) : (
                                        <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-1 rounded whitespace-nowrap border border-slate-200">Đã đủ</span>
                                    )
                                )}
                            </div>
                        </td>
                    </tr>
                );
            })}
        </tbody>
        <tfoot className="bg-slate-800 text-white font-bold sticky bottom-0 z-30 shadow-lg">
            <tr>
                <td colSpan={2} className="border border-slate-700 p-2 text-center sticky left-0 bg-slate-800 z-40 shadow-[2px_0_5px_rgba(0,0,0,0.1)]">TỔNG CỘNG</td>
                <td className="border border-slate-700 p-2 text-right text-amber-300">{formatCurrency(periodTotals.total_income_5).replace('₫', '')}</td>
                {coreOpen && (<>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.basic_salary).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.phone_allowance).replace('₫', '')}</td>
                {allowOpen ? (<>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.parking_allowance).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.makeup_allowance).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.gondola_allowance).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.laptop_allowance).replace('₫', '')}</td>
                </>) : (
                    <td className="border border-slate-700 p-2 text-right">{formatCurrency(allowSum(periodTotals)).replace('₫', '')}</td>
                )}
                </>)}
                <td className="border border-slate-700 p-2 text-center">-</td>
                <td className="border border-slate-700 p-2 text-right text-emerald-300">{formatCurrency(periodTotals.total_actual_salary_8).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-blue-300">{formatCurrency(periodTotals.insurance_salary).replace('₫', '')}</td>
                {dnOpen && (<>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.dn_bhxh).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.dn_bhyt).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.dn_tnld).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.dn_bhtn).replace('₫', '')}</td>
                </>)}
                <td className="border border-slate-700 p-2 text-right text-amber-300">{formatCurrency(periodTotals.dn_total).replace('₫', '')}</td>
                {nldOpen && (<>
                <td className="border border-slate-700 p-2 text-right text-red-300">{formatCurrency(periodTotals.nld_bhxh).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-red-300">{formatCurrency(periodTotals.nld_bhyt).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-red-300">{formatCurrency(periodTotals.nld_bhtn).replace('₫', '')}</td>
                </>)}
                <td className="border border-slate-700 p-2 text-right text-red-300">{formatCurrency(periodTotals.nld_total_9).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-red-300">{formatCurrency(periodTotals.advance).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-red-300">{formatCurrency(periodTotals.other_deductions).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.other_additions).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-amber-300">{formatCurrency(periodTotals.overtime_pay).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-blue-300 text-sm">{formatCurrency(periodTotals.actual_receive).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right">{formatCurrency(periodTotals.cash).replace('₫', '')}</td>
                <td className="border border-slate-700 p-2 text-right text-emerald-300">{formatCurrency(periodTotals.remaining).replace('₫', '')}</td>
                <td colSpan={5} className="border border-slate-700 p-2 text-center print:hidden"></td>
            </tr>
        </tfoot>
    </table>
        ) : tabToRender === 'attendance' ? (
    <table className={`w-full text-xs border-collapse whitespace-nowrap min-w-max ${tableReadOnly ? 'pointer-events-none' : ''}`}>
        <thead className="bg-slate-100 sticky top-0 z-30 shadow-sm">
            <tr>
                <th rowSpan="2" className="border border-slate-300 p-2 text-center font-bold text-slate-700 w-12 min-w-[48px] max-w-[48px] sticky left-0 z-40 bg-slate-100">STT</th>
                <th rowSpan="2" className="border border-slate-300 p-2 text-center font-bold text-slate-700 w-[200px] min-w-[200px] max-w-[200px] sticky left-[48px] md:left-[48px] z-40 bg-slate-100">HỌ VÀ TÊN</th>
                <th rowSpan="2" className="border border-slate-300 p-2 text-center font-bold text-slate-700 w-[80px] min-w-[80px] max-w-[80px] bg-slate-100">PHÉP CÓ</th>
                {Array.from({ length: periodDaysInMonth }).map((_, i) => {
                    const date = new Date(periodYm.y, periodYm.m - 1, i + 1);
                    const dayOfWeek = date.getDay();
                    const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
                    const isSunday = dayOfWeek === 0;
                    
                    return (
                        <th key={`dow-${i}`} className={`border border-slate-300 p-1 text-center text-[10px] font-bold ${isSunday ? 'bg-red-100 text-red-600' : 'text-slate-500 bg-slate-50'}`}>
                            {dayNames[dayOfWeek]}
                        </th>
                    );
                })}
                <th rowSpan="2" className="border border-slate-300 p-2 text-center font-bold text-slate-700 w-20 bg-amber-50">TĂNG CA<br/><span className="text-[10px] text-slate-500">(GIỜ)</span></th>
                <th rowSpan="2" className="border border-slate-300 p-2 text-center font-bold text-slate-700 w-16 bg-blue-50">TỔNG CÔNG<br/><span className="text-[10px] text-slate-500">(ĐÃ CỘNG TĂNG CA)</span></th>
            </tr>
            <tr>
                {Array.from({ length: periodDaysInMonth }).map((_, i) => {
                    const date = new Date(periodYm.y, periodYm.m - 1, i + 1);
                    const isSunday = date.getDay() === 0;
                    const day = i + 1;
                    const isHoliday = getIsHoliday(day, period);
                    
                    return (
                        <th key={i} 
                            onClick={() => isActive && handleToggleHoliday(day)}
                            className={`border border-slate-300 p-1 text-center font-bold w-10 cursor-pointer transition ${isHoliday ? 'bg-blue-600 text-white shadow-inner' : isSunday ? 'bg-red-100 text-red-600' : 'text-slate-700 hover:bg-slate-200'}`}
                            title="Click để đánh dấu/bỏ đánh dấu ngày lễ"
                        >
                            {day}
                        </th>
                    );
                })}
            </tr>
        </thead>
        <tbody>
            {(() => {
                let localStt = 0;
                let currentDept = '';
                return periodCalculatedEmployees.map(emp => {
                    if (emp.isDepartment) {
                        currentDept = emp.department;
                        return (
                            <tr key={emp.id} className="bg-slate-200/80 font-bold">
                                <td className="border border-slate-300 p-2 text-center sticky left-0 z-20 bg-slate-200/80"></td>
                                <td className="border border-slate-300 p-2 sticky left-[48px] md:left-[48px] z-20 bg-slate-200/80 uppercase">{emp.department}</td>
                                <td colSpan={periodDaysInMonth + 2} className="border border-slate-300"></td>
                            </tr>
                        );
                    }
                    
                    localStt++;
                    const actualDays = emp.calculated.actual_days;
                    
                    return (
                        <tr key={emp.id} className="hover:bg-blue-50/50 transition-colors">
                            <td className="border border-slate-300 p-2 text-center font-medium text-slate-500 sticky left-0 z-20 bg-white group-hover:bg-blue-50/50">{localStt}</td>
                            <td className="border border-slate-300 p-2 font-medium text-slate-700 sticky left-[48px] md:left-[48px] z-20 bg-white group-hover:bg-blue-50/50 truncate max-w-[200px]">{emp.name || '---'}</td>
                            <td 
                                className={`border border-slate-300 p-2 text-center font-bold text-blue-600 bg-white transition ${isActive && !viewingHistoryId ? 'cursor-pointer hover:bg-blue-200 group-hover:bg-blue-100' : 'group-hover:bg-blue-50/50'}`}
                                onClick={() => isActive && !viewingHistoryId && setLeaveModal({ isOpen: true, empId: emp.id, name: emp.name, currentBalance: emp.leave_balance === 'N/A' ? 'N/A' : (Number(emp.leave_balance) || 0) })}
                                title={isActive && !viewingHistoryId ? "Click để điều chỉnh phép" : ""}
                            >
                                {getRemainingLeaves(emp, period)}
                            </td>
                            {Array.from({ length: periodDaysInMonth }).map((_, i) => {
                                const day = i + 1;
                                const isSunday = new Date(periodYm.y, periodYm.m - 1, day).getDay() === 0;
                                const isHoliday = getIsHoliday(day, period);
                                const defaultAtt = isHoliday || isSunday ? 0 : 1;
                                let attValue = emp.attendance?.[period]?.[day] ?? defaultAtt;
                                if (isHoliday && attValue === 1) attValue = 0;
                                
                                return (
                                    <td key={day} className={`border border-slate-300 p-0 text-center ${isHoliday ? 'bg-blue-200/80 shadow-inner' : (isSunday && attValue === 1 ? 'bg-red-50/30' : '')}`}>
                                        <button 
                                            onClick={() => handleToggleAttendance(emp.id, day)}
                                            className={`w-full h-full min-h-[54px] font-bold transition hover:opacity-80 ${attValue === 1 ? 'text-emerald-600 hover:bg-slate-200' : attValue === 1.5 ? 'bg-purple-500 text-white' : attValue === 2 ? 'bg-indigo-600 text-white' : attValue === 0.5 ? 'bg-orange-500 text-white' : attValue === 'P' ? 'bg-blue-500 text-white' : attValue === 'P/2' ? 'bg-sky-400 text-white' : 'bg-red-500 text-white'}`}
                                        >
                                            {attValue === 1 ? 'X' : attValue === 1.5 ? '1.5' : attValue === 2 ? '2' : attValue === 0.5 ? '/' : attValue === 'P' ? 'P' : attValue === 'P/2' ? 'P/2' : ''}
                                        </button>
                                    </td>
                                );
                            })}
                            <td className="border border-slate-300 p-0 bg-amber-50/50">
                                <NumberInput value={emp.overtime_hours} onChange={(val) => handleChange(emp.id, 'overtime_hours', val)} className="w-full h-full p-2 outline-none bg-transparent text-center font-bold text-amber-700" />
                            </td>
                            <td className="border border-slate-300 p-2 text-center font-bold text-blue-700 bg-blue-50/50">
                                {actualDays}
                            </td>
                        </tr>
                    );
                });
            })()}
        </tbody>
    </table>
        ) : (
            <table className="w-full text-xs border-collapse whitespace-nowrap min-w-max">
                <thead className="bg-slate-100 sticky top-0 z-30 shadow-sm">
                    <tr>
                        <th className="border border-slate-300 p-2 font-black text-slate-800 text-center w-12 bg-slate-100">STT</th>
                        <th className="border border-slate-300 p-2 font-black text-slate-800 text-left min-w-[200px] sticky left-0 z-40 bg-slate-100">HỌ VÀ TÊN</th>
                        <th className="border border-slate-300 p-2 font-black text-slate-800 text-center w-36 bg-slate-100">BỘ PHẬN</th>
                        <th className="border border-slate-300 p-2 font-black text-slate-800 text-left min-w-[650px] bg-slate-100">PHÂN BỔ CÔNG TRÌNH & TỶ LỆ (%)</th>
                        <th className="border border-slate-300 p-2 font-black text-slate-800 text-center w-24 bg-slate-100">TỔNG TỶ LỆ</th>
                    </tr>
                </thead>
                <tbody>
                    {(() => {
                        let localStt = 0;
                        return periodCalculatedEmployees.map(emp => {
                            if (emp.isDepartment) {
                                return (
                                    <tr key={emp.id} className="bg-slate-100 font-black text-slate-700">
                                        <td colSpan={5} className="border border-slate-300 p-2 text-left uppercase sticky left-0 z-20 bg-slate-100">
                                            {emp.department}
                                        </td>
                                    </tr>
                                );
                            }
                            localStt++;
                            const currentPeriodAllocs = emp.allocations?.[period] || [];
                            const totalRatio = currentPeriodAllocs.reduce((sum, a) => sum + (Number(a.ratio) || 0), 0);
                            const ratioStatusClass = totalRatio === 100 ? 'text-emerald-600' : 'text-red-500';

                            return (
                                <tr key={emp.id} className="hover:bg-slate-50/50 bg-white">
                                    <td className="border border-slate-300 p-2 text-center font-bold text-slate-500">{localStt}</td>
                                    <td className="border border-slate-300 p-2 font-bold text-slate-800 sticky left-0 z-20 bg-white shadow-[2px_0_5px_rgba(0,0,0,0.02)]">
                                        {emp.name}
                                    </td>
                                    <td className="border border-slate-300 p-2 text-center font-semibold text-slate-600">{emp.department}</td>
                                    <td className="border border-slate-300 p-2 text-left">
                                        <div className="space-y-2 py-1">
                                            {currentPeriodAllocs.map((alloc, idx) => (
                                                <div key={idx} className="flex items-center gap-2 bg-slate-50 p-1.5 border border-slate-200 rounded-lg max-w-max">
                                                    <select 
                                                        value={alloc.projectName || ''} 
                                                        onChange={(e) => handleUpdateAllocation(emp.id, idx, 'projectName', e.target.value, period)}
                                                        disabled={tableReadOnly}
                                                        className="px-2 py-1.5 text-xs border border-slate-300 rounded font-bold text-slate-800 bg-white outline-none focus:border-blue-500"
                                                    >
                                                        <option value="">-- Chọn công trình --</option>
                                                        {projects.map(p => {
                                                            const isCompleted = p.status === 'Finish';
                                                            const isCurrent = alloc.projectName === p.name;
                                                            return (
                                                                <option key={p.name} value={p.name} disabled={isCompleted && !isCurrent}>
                                                                    {p.name} {isCompleted ? ' (FINISH)' : ''}
                                                                </option>
                                                            );
                                                        })}
                                                    </select>

                                                    <input 
                                                        type="date" 
                                                        value={alloc.from_date || ''} 
                                                        onChange={(e) => handleUpdateAllocation(emp.id, idx, 'from_date', e.target.value, period)}
                                                        disabled={tableReadOnly}
                                                        className="px-1.5 py-1 text-xs border border-slate-300 rounded font-semibold text-slate-800 bg-white outline-none focus:border-blue-500"
                                                        title="Từ ngày"
                                                    />

                                                    <span className="text-[10px] font-bold text-slate-400">→</span>

                                                    <input 
                                                        type="date" 
                                                        value={alloc.to_date || ''} 
                                                        onChange={(e) => handleUpdateAllocation(emp.id, idx, 'to_date', e.target.value, period)}
                                                        disabled={tableReadOnly}
                                                        className="px-1.5 py-1 text-xs border border-slate-300 rounded font-semibold text-slate-800 bg-white outline-none focus:border-blue-500"
                                                        title="Đến ngày"
                                                    />

                                                    <div className="flex items-center gap-1">
                                                        <input 
                                                            type="number" 
                                                            min="0" 
                                                            max="100"
                                                            value={alloc.ratio === undefined ? '' : alloc.ratio} 
                                                            onChange={(e) => handleUpdateAllocation(emp.id, idx, 'ratio', parseInt(e.target.value, 10) || 0, period)}
                                                            disabled={tableReadOnly}
                                                            className="w-14 px-1.5 py-1 text-xs border border-slate-300 rounded font-bold text-slate-800 text-center bg-white outline-none focus:border-blue-500"
                                                            placeholder="Tỷ lệ %"
                                                        />
                                                        <span className="text-xs font-bold text-slate-500">%</span>
                                                    </div>

                                                    {!tableReadOnly && (
                                                        <button 
                                                            onClick={() => handleDeleteAllocationRow(emp.id, idx, period)}
                                                            className="text-red-500 hover:bg-red-100 p-1.5 rounded transition"
                                                            title="Xóa dòng phân bổ"
                                                        >
                                                            <Trash2 size={14}/>
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                            
                                            {!tableReadOnly && (
                                                <button 
                                                    onClick={() => handleAddAllocationRow(emp.id, period)}
                                                    className="text-xs font-black text-blue-600 flex items-center gap-0.5 hover:text-blue-800 transition"
                                                >
                                                    <Plus size={14}/> Thêm công trình
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                    <td className={`border border-slate-300 p-2 text-center font-black text-sm \${ratioStatusClass}`}>
                                        {totalRatio}%
                                    </td>
                                </tr>
                            );
                        });
                    })()}
                </tbody>
            </table>
        )}
    </div>
        );
    };

    return (
        <>
        {systemModal.isOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200 m-4">
                    <div className="p-6 border-b border-slate-100 flex items-start justify-between">
                        <div>
                            <h3 className="text-lg font-bold text-slate-800">{systemModal.title}</h3>
                            <p className="text-sm text-slate-500 mt-1">{systemModal.message}</p>
                        </div>
                    </div>
                    {(systemModal.type === 'password' || systemModal.type === 'prompt') && (
                        <div className="p-6">
                            <input
                                type={systemModal.type === 'password' ? "password" : "text"}
                                autoFocus
                                placeholder={systemModal.type === 'password' ? "Nhập mật khẩu..." : "Nhập giá trị..."}
                                value={systemModal.password || ''}
                                onChange={(e) => setSystemModal({...systemModal, password: e.target.value, error: ''})}
                                onKeyDown={async (e) => {
                                    if (e.key === 'Enter') {
                                        if (systemModal.onConfirm) {
                                            const res = await systemModal.onConfirm(systemModal.password);
                                            if (res === true) setSystemModal({...systemModal, isOpen: false, password: '', error: ''});
                                            else if (typeof res === 'string') setSystemModal({...systemModal, error: res});
                                        }
                                    }
                                }}
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition"
                            />
                            {systemModal.error && <p className="text-red-500 text-sm mt-2 font-medium">{systemModal.error}</p>}
                        </div>
                    )}
                    <div className="p-4 bg-slate-50 flex justify-end gap-3">
                        {systemModal.type !== 'info' && (
                            <button onClick={() => { systemModal.onCancel?.(); setSystemModal({...systemModal, isOpen: false, password: '', error: ''}) }} className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition">
                                Hủy bỏ
                            </button>
                        )}
                        <button 
                            onClick={async () => {
                                let res;
                                if (systemModal.onConfirm) {
                                    res = await systemModal.onConfirm(systemModal.password);
                                }
                                if (res === true || systemModal.type === 'info') setSystemModal({...systemModal, isOpen: false, password: '', error: ''});
                                else if (typeof res === 'string') setSystemModal({...systemModal, error: res});
                            }} 
                            className={`px-4 py-2 text-sm font-bold text-white shadow-md rounded-xl transition ${systemModal.type === 'info' || systemModal.type === 'confirm' ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-200' : 'bg-red-600 hover:bg-red-700 shadow-red-200'}`}
                        >
                            {systemModal.type === 'info' ? 'Đóng' : 'Xác nhận'}
                        </button>
                    </div>
                </div>
            </div>
        )}

        {leaveModal.isOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200 p-4">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="p-6 border-b border-slate-100">
                        <h3 className="text-xl font-bold text-slate-800">Điều chỉnh số phép</h3>
                        <p className="text-sm text-slate-500 mt-1">Nhân viên: <span className="font-bold text-slate-700">{leaveModal.name}</span></p>
                    </div>
                    <div className="p-6">
                        <label className="block text-sm font-bold text-slate-700 mb-2">Số phép đầu kỳ (Chưa trừ phép đã dùng)</label>
                        <input 
                            type={leaveModal.currentBalance === 'N/A' ? "text" : "number"} 
                            value={leaveModal.currentBalance === 'N/A' ? 'Không tính' : leaveModal.currentBalance}
                            disabled={leaveModal.currentBalance === 'N/A'}
                            onChange={(e) => setLeaveModal({...leaveModal, currentBalance: e.target.value})}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition text-lg font-bold disabled:opacity-50 disabled:bg-slate-200"
                            autoFocus
                            onFocus={(e) => e.target.select()}
                        />
                        <label className="flex items-center gap-2 mt-4 cursor-pointer w-fit p-2 hover:bg-slate-50 rounded-lg transition">
                            <input 
                                type="checkbox" 
                                checked={leaveModal.currentBalance === 'N/A'}
                                onChange={(e) => setLeaveModal({...leaveModal, currentBalance: e.target.checked ? 'N/A' : 0})}
                                className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                            <span className="font-bold text-slate-700 select-none">Không tính phép</span>
                        </label>
                        {leaveModal.empId && leaveModal.currentBalance !== 'N/A' && (
                            <div className="mt-4 p-3 bg-blue-50 rounded-lg text-sm text-blue-800 border border-blue-100">
                                Phép đã dùng trong tháng: <b>{getUsedLeaves(employees.find(e => e.id === leaveModal.empId) || {}, selectedMonth)}</b> ngày<br/>
                                Phép còn lại thực tế: <b>{(Number(leaveModal.currentBalance) || 0) - getUsedLeaves(employees.find(e => e.id === leaveModal.empId) || {}, selectedMonth)}</b> ngày
                            </div>
                        )}
                    </div>
                    <div className="p-4 bg-slate-50 flex justify-end gap-3">
                        <button onClick={() => setLeaveModal({ isOpen: false, empId: null, name: '', currentBalance: 0 })} className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition">
                            Hủy bỏ
                        </button>
                        <button onClick={() => {
                            handleChange(leaveModal.empId, 'leave_balance', leaveModal.currentBalance);
                            setLeaveModal({ isOpen: false, empId: null, name: '', currentBalance: 0 });
                        }} className="px-4 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-200 rounded-xl transition">
                            Cập nhật
                        </button>
                    </div>
                </div>
            </div>
        )}

        {createPeriodModal.isOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200 p-4">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="p-6 border-b border-slate-100">
                        <h3 className="text-xl font-bold text-slate-800">Tạo kỳ lương mới</h3>
                    </div>
                    <div className="p-6">
                        <label className="block text-sm font-bold text-slate-700 mb-2">Nhập tháng (YYYY-MM)</label>
                        <input 
                            type="month" 
                            value={createPeriodModal.periodName}
                            onChange={(e) => setCreatePeriodModal({...createPeriodModal, periodName: e.target.value})}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition font-bold text-slate-800"
                        />
                        <label className="block text-sm font-bold text-slate-700 mb-2 mt-4">Copy dữ liệu từ kỳ</label>
                        <select 
                            value={createPeriodModal.copyFrom}
                            onChange={(e) => setCreatePeriodModal({...createPeriodModal, copyFrom: e.target.value})}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition font-bold text-slate-800"
                        >
                            <option value="">-- Không copy (Dùng dữ liệu hiện tại) --</option>
                            <optgroup label="Kỳ lương nháp">
                                {Object.keys(draftRecords).sort().reverse().map(m => (
                                    <option key={m} value={m}>{m}</option>
                                ))}
                            </optgroup>
                            <optgroup label="Kỳ lương lịch sử">
                                {Object.keys(historyRecords).sort().reverse().map(m => (
                                    <option key={m} value={m}>{m}</option>
                                ))}
                            </optgroup>
                        </select>
                        <p className="text-xs text-slate-500 mt-2">Dữ liệu nhân sự và mức lương sẽ được kế thừa từ kỳ được chọn.</p>
                    </div>
                    <div className="p-4 bg-slate-50 flex justify-end gap-3">
                        <button onClick={() => setCreatePeriodModal({ isOpen: false, periodName: '', copyFrom: '' })} className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition">
                            Hủy bỏ
                        </button>
                        <button onClick={handleCreateNewPeriod} className="px-4 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-200 rounded-xl transition">
                            Tạo mới
                        </button>
                    </div>
                </div>
            </div>
        )}

        {salaryTxModal.isOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200 p-4">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="p-6 border-b border-slate-100">
                        <h3 className="text-xl font-bold text-slate-800">Tạo Phiếu Chi Lương</h3>
                        <p className="text-sm text-slate-500 mt-1">Kỳ: <span className="font-bold text-slate-700">{salaryTxModal.monthId}</span></p>
                    </div>
                    <div className="p-6">
                        <label className="block text-sm font-bold text-slate-700 mb-2">Chọn công trình mặc định (phần chưa phân bổ) <span className="text-red-500">*</span></label>
                        <select 
                            value={salaryTxModal.selectedProject}
                            onChange={(e) => setSalaryTxModal({...salaryTxModal, selectedProject: e.target.value})}
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 transition"
                        >
                            <option value="">-- Chọn công trình --</option>
                            {projects.map(p => {
                                 const isCompleted = p.status === 'Finish';
                                 const isCurrentProject = salaryTxModal.selectedProject === p.name;
                                 return (
                                     <option key={p.name} value={p.name} disabled={isCompleted && !isCurrentProject}>
                                         {p.name} {isCompleted ? ' (FINISH - ĐÃ KHÓA)' : ''}
                                     </option>
                                );
                            })}
                        </select>
                    </div>
                    <div className="p-4 bg-slate-50 flex justify-end gap-3">
                        <button onClick={() => setSalaryTxModal({ isOpen: false, monthId: null, data: null, selectedProject: '' })} className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition">
                            Hủy bỏ
                        </button>
                        <button onClick={handleCreateSalaryTransaction} className="px-4 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-md shadow-emerald-200 rounded-xl transition">
                            Tạo phiếu chi
                        </button>
                    </div>
                </div>
            </div>
        )}

        {addEmployeeModal.isOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200 p-4">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
                    <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                        <div className="flex items-center gap-3">
                            <div className="bg-blue-100 p-2 rounded-xl">
                                <Plus size={20} className="text-blue-600" />
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-slate-800">Thêm Nhân Viên Mới</h3>
                                <p className="text-xs text-slate-500 font-medium">Nhập thông tin chi tiết cho nhân viên</p>
                            </div>
                        </div>
                        <button onClick={() => setAddEmployeeModal({ isOpen: false })} className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-2 rounded-xl transition"><X size={20}/></button>
                    </div>
                    
                    <div className="p-6 overflow-y-auto custom-scrollbar flex-1 bg-slate-50/30">
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                            {/* Cột trái: Thông tin chính */}
                            <div className="space-y-6">
                                <section>
                                    <h4 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-xs">1</span>
                                        Thông tin chung
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="space-y-1.5">
                                            <label className="text-xs font-bold text-slate-600">HỌ VÀ TÊN <span className="text-red-500">*</span></label>
                                            <input type="text" value={newEmpData.name} onChange={e => setNewEmpData({...newEmpData, name: e.target.value})} className="w-full px-4 py-4 border border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 font-medium text-slate-800 transition" placeholder="VD: Nguyễn Văn A" autoFocus/>
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="text-xs font-bold text-slate-600">PHÒNG BAN <span className="text-red-500">*</span></label>
                                            <select value={newEmpData.department} onChange={e => setNewEmpData({...newEmpData, department: e.target.value})} className="w-full px-4 py-4 border border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 font-medium text-slate-800 transition uppercase">
                                                {[...new Set([...DEPARTMENTS, ...employees.filter(e => e.isDepartment).map(e => e.department)])].map(d => <option key={d} value={d}>{d}</option>)}
                                                <option value="Khác...">Khác (Tự nhập mới)...</option>
                                            </select>
                                            {newEmpData.department === 'Khác...' && (
                                                <input type="text" value={newEmpData.customDepartment} onChange={e => setNewEmpData({...newEmpData, customDepartment: e.target.value})} className="w-full px-4 py-4 mt-2 border border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 font-medium text-slate-800 transition uppercase animate-in slide-in-from-top-2" placeholder="Nhập tên phòng ban mới..." />
                                            )}
                                        </div>
                                    </div>
                                </section>

                                <section>
                                    <h4 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-xs">2</span>
                                        Lương & BHXH
                                    </h4>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="space-y-1.5">
                                            <label className="text-xs font-bold text-slate-600">LƯƠNG CƠ BẢN</label>
                                            <div className="relative">
                                                <NumberInput value={newEmpData.basic_salary} onChange={val => setNewEmpData({...newEmpData, basic_salary: val})} className="w-full pl-4 pr-8 py-4 border border-slate-200 rounded-xl outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 font-bold text-slate-800 transition text-left" />
                                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 font-medium text-sm">₫</span>
                                            </div>
                                        </div>
                                        <div className="space-y-1.5">
                                            <label className="text-xs font-bold text-slate-600">LƯƠNG ĐÓNG BHXH</label>
                                            <div className="relative">
                                                <NumberInput value={newEmpData.insurance_salary} onChange={val => setNewEmpData({...newEmpData, insurance_salary: val})} className="w-full pl-4 pr-8 py-4 border border-slate-200 rounded-xl outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 font-bold text-blue-700 transition text-left" />
                                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 font-medium text-sm">₫</span>
                                            </div>
                                        </div>
                                    </div>
                                </section>
                            </div>

                            {/* Cột phải: Phụ cấp */}
                            <div>
                                <section className="bg-white border border-slate-100 p-5 rounded-2xl shadow-sm h-full">
                                    <h4 className="text-sm font-bold text-slate-800 mb-5 flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-xs">3</span>
                                        Các khoản phụ cấp
                                    </h4>
                                    <div className="space-y-4">
                                        {[
                                            { id: 'phone_allowance', label: 'PHỤ CẤP ĐIỆN THOẠI', icon: '📱' },
                                            { id: 'parking_allowance', label: 'PHỤ CẤP GỬI XE', icon: '🛵' },
                                            { id: 'makeup_allowance', label: 'PHỤ CẤP SON PHẤN', icon: '💄' },
                                            { id: 'gondola_allowance', label: 'PHỤ CẤP TRỌ', icon: '🏠' },
                                            { id: 'laptop_allowance', label: 'PHỤ CẤP LAPTOP', icon: '💻' },
                                        ].map(item => (
                                            <div key={item.id} className="flex items-center justify-between gap-4 p-2 hover:bg-slate-50 rounded-xl transition">
                                                <label className="text-xs font-bold text-slate-600 flex items-center gap-2 whitespace-nowrap">
                                                    <span className="text-base">{item.icon}</span> {item.label}
                                                </label>
                                                <div className="relative w-40">
                                                    <NumberInput value={newEmpData[item.id]} onChange={val => setNewEmpData({...newEmpData, [item.id]: val})} className="w-full pl-3 pr-8 py-2 border border-slate-200 rounded-lg outline-none focus:border-amber-500 focus:ring-4 focus:ring-amber-500/10 font-bold text-slate-700 transition text-right" />
                                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 font-medium text-sm">₫</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </section>
                            </div>
                        </div>
                    </div>
                    
                    <div className="p-4 px-6 bg-white flex justify-end gap-3 border-t border-slate-100 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.02)]">
                        <button onClick={handleAddEmployeeSubmit} className="px-6 py-4 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-200 rounded-xl transition flex items-center gap-2">
                            <Plus size={18}/> Lưu Nhân Viên
                        </button>
                    </div>
                </div>
            </div>
        )}
        
        <div className="animate-in fade-in duration-500 bg-white p-4 rounded-2xl shadow-sm border border-slate-200">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between mb-6 gap-4">
                <div>
                    <h2 className="text-2xl font-black text-slate-800 uppercase">
                        {activeTab === 'salary' ? 'Bảng Lương Nhân Viên' : activeTab === 'attendance' ? 'Bảng Chấm Công' : 'Lịch Sử Lưu Trữ'}
                    </h2>
                    <div className="flex items-center gap-2 mt-1">
                        <p className="text-slate-500 text-sm">
                            {activeTab !== 'history' && <>Tháng <span className="font-bold text-blue-600">{selectedMonth}</span></>}
                            {activeTab === 'salary' && ` • Công chuẩn:`}
                        </p>
                        {activeTab === 'salary' && (
                            viewingHistoryId && historyRecords[viewingHistoryId] ? (
                                <span className="text-sm font-bold text-slate-700">{historyRecords[viewingHistoryId].globalStandardDays} ngày</span>
                            ) : (
                                <div className="flex items-center gap-1">
                                    <input 
                                        type="number" 
                                        value={globalStandardDays} 
                                        onChange={(e) => setGlobalStandardDays(Number(e.target.value) || 0)} 
                                        className="w-16 px-2 py-0.5 text-sm border border-slate-300 rounded font-bold text-center focus:outline-none focus:border-blue-500 text-amber-700 bg-amber-50"
                                        min="1"
                                        max="31"
                                    />
                                    <span className="text-sm text-slate-500">ngày</span>
                                </div>
                            )
                        )}
                    </div>
                </div>
                
                <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
                    <button 
                        onClick={() => {
                            if (activeTab === 'history') {
                                setActiveTab('salary');
                                setViewingHistoryId(null);
                            }
                        }}
                        className={`flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg transition ${activeTab !== 'history' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                        <List size={16} /> Bảng Lương
                    </button>
                    <button 
                        onClick={() => setActiveTab('history')}
                        className={`flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg transition ${activeTab === 'history' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                        <Archive size={16} /> Lịch Sử
                    </button>
                </div>

                <div className="flex flex-wrap gap-2 items-center">
                    {activeTab !== 'history' && !viewingHistoryId ? (
                        <div className="flex items-center gap-2 border border-slate-200 rounded-xl p-1 bg-white shadow-sm">
                            <button 
                                onClick={() => {
                                    const draftKeys = Object.keys(draftRecords).sort().reverse();
                                    const historyKeys = Object.keys(historyRecords).sort().reverse();
                                    const defaultCopy = viewingHistoryId || draftKeys[0] || historyKeys[0] || '';
                                    setCreatePeriodModal({ isOpen: true, periodName: '', copyFrom: defaultCopy });
                                }}
                                className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg text-sm font-bold transition flex items-center gap-1 shadow-sm"
                                title="Tạo kỳ lương mới"
                            >
                                <Plus size={16} /> Tạo Kỳ
                            </button>
                        </div>
                    ) : viewingHistoryId ? (
                        <div className="bg-amber-100 text-amber-800 px-4 py-2 rounded-xl font-bold border border-amber-200 flex items-center gap-2 shadow-sm">
                            <Calendar size={18} /> Đang xem kỳ đã chốt: {selectedMonth}
                        </div>
                    ) : null}
                    {activeTab === 'salary' && (
                        <>
                            {!viewingHistoryId && (
                                <button onClick={() => setAddEmployeeModal({ isOpen: true })} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 transition shadow-lg shadow-blue-200">
                                    <Plus size={16} /> Thêm Nhân Viên
                                </button>
                            )}
                            <button onClick={() => window.print()} className="bg-slate-700 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 transition">
                                <Printer size={16} /> In
                            </button>
                            <button onClick={exportExcel} className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 transition shadow-lg shadow-emerald-200">
                                <Download size={16} /> Excel
                            </button>
                        </>
                    )}
                </div>
            </div>

            {activeTab === 'history' && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 min-h-[400px]">
                    <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2"><Archive size={20} className="text-blue-600"/> Lịch Sử Lương Đã Chốt</h3>
                    {Object.keys(historyRecords).length === 0 ? (
                        <div className="text-center text-slate-500 py-10">Chưa có dữ liệu lịch sử nào được lưu.</div>
                    ) : (
                        <div className="space-y-6">
                            {Object.entries(historyRecords).sort((a,b) => b[0].localeCompare(a[0])).map(([monthId, data]) => {
                                if (!historyTransactions[monthId]) {
                                    fetchHistoryTransactions(monthId);
                                }
                                const isExpanded = viewingHistoryId === monthId;
                                return (
                                <div key={monthId} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                                    <div 
                                        className={`flex items-center justify-between p-4 cursor-pointer hover:bg-slate-50 transition ${isExpanded ? 'bg-slate-50 border-b border-slate-200' : 'bg-slate-100'}`}
                                        onClick={() => {
                                            if (isExpanded) {
                                                setViewingHistoryId(null);
                                                setSelectedMonth('');
                                            } else {
                                                setViewingHistoryId(monthId);
                                                setSelectedMonth(monthId);
                                                fetchHistoryTransactions(monthId);
                                            }
                                        }}
                                    >
                                        <div>
                                            <h4 className="font-bold text-lg text-slate-800 flex items-center gap-2">
                                                <Calendar size={20} className="text-blue-600"/> {monthId}
                                            </h4>
                                            <p className="text-sm text-slate-500 mt-1">Lưu lúc: {new Date(data.timestamp).toLocaleString('vi-VN')}</p>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <button 
                                                onClick={(e) => { e.stopPropagation(); handleRevertHistory(monthId); }}
                                                className="bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold px-3 py-1.5 rounded-lg text-sm transition flex items-center justify-center gap-1"
                                                title="Đưa kỳ này về trạng thái nháp"
                                            >
                                                <RotateCcw size={14} /> Hoàn tác
                                            </button>
                                            <button 
                                                onClick={(e) => { e.stopPropagation(); handleDeleteHistory(monthId); }}
                                                className="bg-red-50 hover:bg-red-100 text-red-700 font-bold px-3 py-1.5 rounded-lg text-sm transition flex items-center justify-center gap-1"
                                                title="Xóa vĩnh viễn"
                                            >
                                                <Trash2 size={14} /> Xóa
                                            </button>
                                            {isExpanded ? <ChevronDown size={24} className="text-slate-400 ml-2"/> : <ChevronRight size={24} className="text-slate-400 ml-2"/>}
                                        </div>
                                    </div>

                                    {isExpanded && (
                                        <div className="bg-white p-0 relative" onClick={(e) => e.stopPropagation()}>
                                            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                                                <div className="flex items-center gap-2 bg-slate-200/50 p-1 rounded-lg">
                                                    <button onClick={() => setHistorySubTab('salary')} className={`flex items-center gap-2 px-4 py-1.5 text-sm font-bold rounded-md transition ${historySubTab === 'salary' ? 'bg-white shadow text-blue-600' : 'text-slate-600 hover:bg-slate-200'}`}><List size={16} /> Bảng Tính Lương</button>
                                                    <button onClick={() => setHistorySubTab('attendance')} className={`flex items-center gap-2 px-4 py-1.5 text-sm font-bold rounded-md transition ${historySubTab === 'attendance' ? 'bg-white shadow text-blue-600' : 'text-slate-600 hover:bg-slate-200'}`}><CheckSquare size={16} /> Bảng Chấm Công</button>
                                                    <button onClick={() => setHistorySubTab('allocation')} className={`flex items-center gap-2 px-4 py-1.5 text-sm font-bold rounded-md transition ${historySubTab === 'allocation' ? 'bg-white shadow text-blue-600' : 'text-slate-600 hover:bg-slate-200'}`}><Plus size={16} /> Phân Bổ Nhân Sự</button>
                                                </div>
                                            </div>
                                            <div className="overflow-x-auto custom-scrollbar relative bg-white">
                                                {renderTableContent(historySubTab)}
                                            </div>
                                        </div>
                                    )}

                                    {isExpanded && historyTransactions[monthId] && historyTransactions[monthId].length > 0 && (
                                        <div className="bg-slate-50 p-4 border-t border-slate-200">
                                            <h5 className="font-bold text-slate-700 text-sm mb-2">Các phiếu chi đã xuất:</h5>
                                            <div className="flex flex-wrap gap-2">
                                                {historyTransactions[monthId].map(tx => (
                                                    <div key={tx.id} className="bg-white border border-slate-200 rounded p-2 text-xs flex flex-col gap-1 shadow-sm">
                                                        <span className="font-bold text-slate-700">{tx.note}</span>
                                                        <span className="text-red-600 font-bold">{new Intl.NumberFormat('vi-VN').format(tx.debit)} đ</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {activeTab !== 'history' && (
                <div className="space-y-4">
                    {getDraftPeriods().length === 0 ? (
                        <div className="text-center text-slate-500 py-10 bg-slate-50 rounded-xl border border-slate-200">
                            Chưa có kỳ lương nào. Hãy bấm &quot;Tạo Kỳ&quot; để bắt đầu.
                        </div>
                    ) : (
                        getDraftPeriods().map(period => {
                            const isExpanded = expandedPeriods.includes(period);
                            const isActive = selectedMonth === period;
                            return (
                                <div key={period} className={`bg-white rounded-xl border shadow-sm flex flex-col overflow-hidden transition ${isActive ? 'border-blue-400 ring-1 ring-blue-200' : 'border-slate-200'}`}>
                                    <div 
                                        className={`flex items-center justify-between p-4 cursor-pointer hover:bg-slate-50 transition ${isExpanded ? 'bg-slate-50 border-b border-slate-200' : ''}`}
                                        onClick={() => togglePeriodExpand(period)}
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className={`p-2 rounded-lg ${isActive ? 'bg-blue-100 text-blue-700' : 'bg-blue-50 text-blue-600'}`}>
                                                <Calendar size={20} />
                                            </div>
                                            <div>
                                                <div className="font-bold text-slate-800 text-lg flex items-center gap-2">
                                                    {period}
                                                    {isActive && <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full uppercase tracking-wide">Đang sửa</span>}
                                                </div>
                                                <div className="text-xs text-slate-500 mt-1">Bảng lương và chấm công tạm tính — mỗi kỳ lưu độc lập</div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 text-slate-400">
                                            {isExpanded && isActive && (
                                                <>
                                                    <button 
                                                        onClick={(e) => { e.stopPropagation(); handleDeleteDraftPeriod(period); }} 
                                                        className="bg-red-50 hover:bg-red-100 text-red-500 px-3 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 transition shadow-sm mr-2"
                                                    >
                                                        <Trash2 size={16} /> Xóa
                                                    </button>
                                                    <button 
                                                        onClick={(e) => { e.stopPropagation(); handleSaveDraft(period); }} 
                                                        className="bg-blue-500 hover:bg-blue-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 transition shadow-lg shadow-blue-200 mr-2"
                                                    >
                                                        <Save size={16} /> Lưu
                                                    </button>
                                                    <button 
                                                        onClick={(e) => { e.stopPropagation(); handleSaveMonth(); }} 
                                                        className="bg-amber-500 hover:bg-amber-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold flex items-center gap-1 transition shadow-lg shadow-amber-200 mr-2"
                                                    >
                                                        <Save size={16} /> Chốt Tháng
                                                    </button>
                                                </>
                                            )}
                                            {isExpanded ? <ChevronDown size={24}/> : <ChevronRight size={24}/>}
                                        </div>
                                    </div>
                                    {isExpanded && (
                                        <div className="bg-white p-0 relative" onClick={(e) => e.stopPropagation()}>
                                            {!isActive && (
                                                <div className="px-4 py-2 bg-amber-50 border-b border-amber-100 text-sm text-amber-800">
                                                    Đang xem ở chế độ chỉ đọc. Click tiêu đề kỳ để chuyển sang chỉnh sửa kỳ này.
                                                </div>
                                            )}
                                            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                                                <div className="flex items-center gap-2 bg-slate-200/50 p-1 rounded-lg">
                                                    <button onClick={() => { if (isActive) setActiveTab('salary'); else activatePeriod(period); }} className={`flex items-center gap-2 px-4 py-1.5 text-sm font-bold rounded-md transition ${activeTab === 'salary' && isActive ? 'bg-white shadow text-blue-600' : 'text-slate-600 hover:bg-slate-200'}`}><List size={16} /> Bảng Tính Lương</button>
                                                    <button onClick={() => { if (!isActive) activatePeriod(period); setActiveTab('attendance'); }} className={`flex items-center gap-2 px-4 py-1.5 text-sm font-bold rounded-md transition ${activeTab === 'attendance' && isActive ? 'bg-white shadow text-blue-600' : 'text-slate-600 hover:bg-slate-200'}`}><CheckSquare size={16} /> Bảng Chấm Công</button>
                                                    <button onClick={() => { if (!isActive) activatePeriod(period); setActiveTab('allocation'); }} className={`flex items-center gap-2 px-4 py-1.5 text-sm font-bold rounded-md transition ${activeTab === 'allocation' && isActive ? 'bg-white shadow text-blue-600' : 'text-slate-600 hover:bg-slate-200'}`}><Plus size={16} /> Phân Bổ Nhân Sự</button>
                                                </div>
                                            </div>
                                            {renderTableContent(undefined, period)}
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            )}
            
            {activeTab === 'attendance' && (
                <div className="mt-4 flex flex-wrap gap-4 text-sm text-slate-600 font-medium">
                    <div className="flex items-center gap-1"><span className="text-emerald-600 font-bold">X</span> : Đủ công (1 ngày)</div>
                    <div className="flex items-center gap-1"><span className="w-4 h-4 bg-purple-500 text-white flex items-center justify-center rounded text-[10px] font-bold">1.5</span> : x1.5</div>
                    <div className="flex items-center gap-1"><span className="w-4 h-4 bg-indigo-600 text-white flex items-center justify-center rounded text-[10px] font-bold">2</span> : x2</div>
                    <div className="flex items-center gap-1"><span className="w-4 h-4 bg-orange-500 text-white flex items-center justify-center rounded text-xs font-bold">/</span> : Nửa ngày (0.5 ngày)</div>
                    <div className="flex items-center gap-1"><span className="w-4 h-4 bg-blue-500 text-white flex items-center justify-center rounded text-xs font-bold">P</span> : Nghỉ có phép (1 ngày)</div>
                    <div className="flex items-center gap-1"><span className="w-8 h-4 bg-sky-400 text-white flex items-center justify-center rounded text-[10px] font-bold">P/2</span> : Nghỉ nửa ngày phép</div>
                    <div className="flex items-center gap-1"><span className="w-4 h-4 bg-red-500 inline-block rounded"></span> : Nghỉ (0 ngày)</div>
                    <div className="w-full text-blue-600 mt-1">• Click vào tiêu đề ngày (1, 2, 3...) để đổi ngày đó thành Ngày Lễ. Ngày lễ sẽ có nền màu xanh.</div>
                </div>
            )}
        </div>

        {allocationModal.isOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50">
                        <div>
                            <h3 className="text-xl font-bold text-slate-800">Phân bổ công trình</h3>
                            <p className="text-sm text-slate-500 mt-1">
                                {allocationModal.name} - Kỳ: {allocationModal.month}
                            </p>
                        </div>
                        <button onClick={() => setAllocationModal({ isOpen: false, empId: null, name: '', month: '', allocations: [] })} className="text-slate-400 hover:text-slate-600 bg-white hover:bg-slate-100 rounded-full p-2 transition">
                            <X size={20} />
                        </button>
                    </div>
                    <div className="p-5 max-h-[60vh] overflow-y-auto space-y-4">
                        <div className="bg-blue-50 text-blue-800 p-3 rounded-xl text-sm font-medium">
                            Nhập tỷ lệ % phân bổ lương cho từng công trình. Tổng tỷ lệ nên là 100%.
                        </div>
                        
                        {projects.map(proj => {
                            const currentAlloc = allocationModal.allocations.find(a => a.projectId === proj.id)?.ratio || '';
                            return (
                                <div key={proj.id} className="flex items-center justify-between p-3 border border-slate-200 rounded-xl hover:border-blue-300 transition bg-slate-50/50">
                                    <div className="font-bold text-slate-700">{proj.name}</div>
                                    <div className="flex items-center gap-2">
                                        <input 
                                            type="number"
                                            value={currentAlloc}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setAllocationModal(prev => {
                                                    const newAllocs = [...prev.allocations];
                                                    const idx = newAllocs.findIndex(a => a.projectId === proj.id);
                                                    if (idx >= 0) {
                                                        if (val === '') newAllocs.splice(idx, 1);
                                                        else newAllocs[idx].ratio = Number(val);
                                                    } else if (val !== '') {
                                                        newAllocs.push({ projectId: proj.id, ratio: Number(val), projectName: proj.name });
                                                    }
                                                    return { ...prev, allocations: newAllocs };
                                                });
                                            }}
                                            placeholder="0"
                                            className="w-20 px-3 py-1.5 border border-slate-300 rounded-lg text-right font-bold focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                                            min="0"
                                            max="100"
                                        />
                                        <span className="text-slate-500 font-bold">%</span>
                                    </div>
                                </div>
                            );
                        })}
                        
                        {projects.length === 0 && (
                            <div className="text-center text-slate-500 py-4">Không có công trình nào.</div>
                        )}
                        
                        <div className="flex justify-between items-center pt-4 border-t border-slate-100 mt-4">
                            <span className="font-bold text-slate-600">Tổng phân bổ:</span>
                            <span className={`font-black text-lg ${allocationModal.allocations.reduce((s,a) => s + a.ratio, 0) === 100 ? 'text-emerald-600' : 'text-amber-600'}`}>
                                {allocationModal.allocations.reduce((s,a) => s + a.ratio, 0)}%
                            </span>
                        </div>
                    </div>
                    <div className="p-4 bg-slate-50 flex justify-end gap-3 border-t border-slate-100">
                        <button onClick={() => setAllocationModal({ isOpen: false, empId: null, name: '', month: '', allocations: [] })} className="px-5 py-4 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition">
                            Hủy bỏ
                        </button>
                        <button 
                            onClick={() => {
                                setEmployees(prev => prev.map(emp => {
                                    if (emp.id === allocationModal.empId) {
                                        const parts = allocationModal.month.split('-');
                                        const year = parseInt(parts[0], 10);
                                        const month = parseInt(parts[1], 10);
                                        const daysInMonth = new Date(year, month, 0).getDate();
                                        const startStr = `${allocationModal.month}-01`;
                                        const endStr = `${allocationModal.month}-${String(daysInMonth).padStart(2, '0')}`;

                                        const updatedAllocs = allocationModal.allocations.map(alloc => {
                                            if (alloc.ratio === 100 && (!alloc.from_date || !alloc.to_date)) {
                                                return {
                                                    ...alloc,
                                                    from_date: startStr,
                                                    to_date: endStr
                                                };
                                            }
                                            return alloc;
                                        });

                                        return {
                                            ...emp,
                                            allocations: {
                                                ...(emp.allocations || {}),
                                                [allocationModal.month]: updatedAllocs
                                            }
                                        };
                                    }
                                    return emp;
                                }));
                                setAllocationModal({ isOpen: false, empId: null, name: '', month: '', allocations: [] });
                            }} 
                            className="px-5 py-4 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-200 rounded-xl transition"
                        >
                            Lưu Phân Bổ
                        </button>
                    </div>
                </div>
            </div>
        )}

        {paymentModal.isOpen && (() => {
            const isTechnical = paymentModal.department === 'KỸ THUẬT' || paymentModal.department === 'KỸ THUẬT GONDOLA';
            const validAllocs = paymentModal.allocations.filter(a => a.project_name);
            const hasProjects = validAllocs.length > 0;
            const totalRatio = validAllocs.reduce((sum, a) => sum + (Number(a.ratio) || 0), 0);
            const totalSalary = paymentModal.actualSalary;
            const totalOther = paymentModal.otherAdditions;
            const totalOvertime = paymentModal.overtimePay || 0;
            const totalOverall = totalSalary + totalOther + totalOvertime;
            const companyBhxh = paymentModal.companyBhxh;
            
            return (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200 p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl overflow-hidden flex flex-col max-h-[95vh] pointer-events-auto">
                        <div className="bg-slate-900 px-6 py-4 flex justify-between items-center shrink-0">
                            <div>
                                <h3 className="text-xl font-bold text-white">Hạch toán Lương & Phụ Cấp</h3>
                                <p className="text-slate-400 text-sm mt-1">Nhân viên: <span className="font-bold text-white">{paymentModal.empName}</span> - Kỳ: {paymentModal.monthId}</p>
                            </div>
                            <button onClick={() => setPaymentModal({isOpen: false, empId: null, empName: '', department: '', amount: 0, code: '6421', corresponding_account: '3341', otherAdditionsCode: '811', otherAdditionsAccount: '1111', overtimeCode: '6421', overtimeAccount: '1111', recipient: '', note: '', allocations: [{id: Date.now(), project_name: '', from_date: '', to_date: ''}], monthId: null, globalStandardDays: 26, actualSalary: 0, companyBhxh: 0, otherAdditions: 0, overtimePay: 0, remaining: 0})} className="text-slate-400 hover:text-white transition"><X /></button>
                        </div>
                        
                        <div className="p-6 overflow-y-auto custom-scrollbar space-y-6 bg-slate-50 flex-1">
                            {!hasProjects ? (
                                <div className="bg-red-50 border-2 border-red-200 text-red-700 p-8 rounded-xl flex flex-col items-center justify-center space-y-3">
                                    <h4 className="text-xl font-black">Lỗi: Chưa thiết lập công trình</h4>
                                    <p className="font-medium text-center text-red-600">Nhân viên này chưa được phân bổ công trình nào trong kỳ.<br/>Hệ thống yêu cầu phải có ít nhất 1 công trình để tính toán và hạch toán chi phí.</p>
                                </div>
                            ) : (
                                <>
                                    {/* 4 CỘT: LƯƠNG & PHỤ CẤP, CỘNG KHÁC, TĂNG CA, BHXH */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                                        {/* CỘT 1: LƯƠNG & PHỤ CẤP */}
                                        <div className="bg-white border border-blue-200 rounded-xl overflow-hidden shadow-sm">
                                            <div className="bg-blue-50 px-3 py-2 border-b border-blue-200 flex justify-between items-center">
                                                <h4 className="font-black text-blue-800 text-[11px]">1. LƯƠNG & PHỤ CẤP</h4>
                                                <span className="font-black text-blue-600 text-sm">{formatCurrency(totalSalary)} ₫</span>
                                            </div>
                                            <div className="p-3 space-y-3">
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Mã chi</label>
                                                    <input type="text" list="salary-code-list" value={paymentModal.code} onChange={e => setPaymentModal({...paymentModal, code: e.target.value})} className="w-full border border-slate-200 rounded px-2 py-1 font-bold text-slate-800 focus:border-blue-500 outline-none text-xs" placeholder="Nhập/Chọn mã..." />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Tài khoản đối ứng (Có)</label>
                                                    <select value={paymentModal.corresponding_account} onChange={e => setPaymentModal({...paymentModal, corresponding_account: e.target.value})} className="w-full border border-slate-200 rounded md:px-2 md:py-1 font-bold text-slate-800 focus:border-blue-500 outline-none bg-amber-50 text-xs">
                                                        <option value="3341">3341 - Phải trả người lao động</option>
                                                        <option value="1111">1111 - Tiền mặt</option>
                                                        <option value="1121">1121 - Tiền gửi ngân hàng</option>
                                                    </select>
                                                </div>
                                            </div>
                                        </div>

                                        {/* CỘT 2: CỘNG KHÁC */}
                                        <div className="bg-white border border-purple-200 rounded-xl overflow-hidden shadow-sm">
                                            <div className="bg-purple-50 px-3 py-2 border-b border-purple-200 flex justify-between items-center">
                                                <h4 className="font-black text-purple-800 text-[11px]">2. CỘNG KHÁC</h4>
                                                <span className="font-black text-purple-600 text-sm">{formatCurrency(totalOther)} ₫</span>
                                            </div>
                                            <div className="p-3 space-y-3">
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Mã chi</label>
                                                    <input type="text" list="other-code-list" value={paymentModal.otherAdditionsCode || '811'} onChange={e => setPaymentModal({...paymentModal, otherAdditionsCode: e.target.value})} className="w-full border border-slate-200 rounded px-2 py-1 font-bold text-slate-800 focus:border-purple-500 outline-none text-xs" placeholder="Nhập/Chọn mã..." />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Tài khoản đối ứng (Có)</label>
                                                    <select value={paymentModal.otherAdditionsAccount || paymentModal.corresponding_account} onChange={e => setPaymentModal({...paymentModal, otherAdditionsAccount: e.target.value})} className="w-full border border-slate-200 rounded md:px-2 md:py-1 font-bold text-slate-800 focus:border-purple-500 outline-none bg-amber-50 text-xs">
                                                        <option value="3341">3341 - Phải trả người lao động</option>
                                                        <option value="1111">1111 - Tiền mặt</option>
                                                        <option value="1121">1121 - Tiền gửi ngân hàng</option>
                                                    </select>
                                                </div>
                                            </div>
                                        </div>

                                        {/* CỘT 3: TĂNG CA */}
                                        <div className="bg-white border border-amber-200 rounded-xl overflow-hidden shadow-sm">
                                            <div className="bg-amber-50 px-3 py-2 border-b border-amber-200 flex justify-between items-center">
                                                <h4 className="font-black text-amber-800 text-[11px]">3. TĂNG CA</h4>
                                                <span className="font-black text-amber-600 text-sm">{formatCurrency(totalOvertime)} ₫</span>
                                            </div>
                                            <div className="p-3 space-y-3">
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Mã chi</label>
                                                    <input type="text" list="salary-code-list" value={paymentModal.overtimeCode || paymentModal.code} onChange={e => setPaymentModal({...paymentModal, overtimeCode: e.target.value})} className="w-full border border-slate-200 rounded px-2 py-1 font-bold text-slate-800 focus:border-amber-500 outline-none text-xs" placeholder="Nhập/Chọn mã..." />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Tài khoản đối ứng (Có)</label>
                                                    <select value={paymentModal.overtimeAccount || paymentModal.corresponding_account} onChange={e => setPaymentModal({...paymentModal, overtimeAccount: e.target.value})} className="w-full border border-slate-200 rounded md:px-2 md:py-1 font-bold text-slate-800 focus:border-amber-500 outline-none bg-amber-50 text-xs">
                                                        <option value="3341">3341 - Phải trả người lao động</option>
                                                        <option value="1111">1111 - Tiền mặt</option>
                                                        <option value="1121">1121 - Tiền gửi ngân hàng</option>
                                                    </select>
                                                </div>
                                            </div>
                                        </div>

                                        {/* CỘT 4: BHXH CÔNG TY ĐÓNG */}
                                        <div className="bg-white border border-emerald-200 rounded-xl overflow-hidden shadow-sm">
                                            <div className="bg-emerald-50 px-3 py-2 border-b border-emerald-200 flex justify-between items-center">
                                                <h4 className="font-black text-emerald-800 text-[11px]">4. BHXH ĐÓNG</h4>
                                                <span className="font-black text-emerald-600 text-sm">{formatCurrency(companyBhxh)} ₫</span>
                                            </div>
                                            <div className="p-3 space-y-3">
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Mã chi</label>
                                                    <input type="text" list="salary-code-list" value={paymentModal.bhxhCode || paymentModal.code} onChange={e => setPaymentModal({...paymentModal, bhxhCode: e.target.value})} className="w-full border border-slate-200 rounded px-2 py-1 font-bold text-slate-800 focus:border-emerald-500 outline-none text-xs" placeholder="Nhập/Chọn mã..." />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Tài khoản đối ứng (Có)</label>
                                                    <select disabled className="w-full border border-slate-200 rounded md:px-2 md:py-1 font-bold text-slate-500 bg-slate-100 cursor-not-allowed appearance-none text-xs">
                                                        <option value="3383">3383 - Bảo hiểm xã hội</option>
                                                    </select>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <datalist id="salary-code-list">
                                        <option value="6421">6421 - Chi phí nhân viên bán hàng</option>
                                        <option value="6422">6422 - Chi phí nhân viên quản lý</option>
                                        <option value="6427">6427 - Chi phí QLDN bằng tiền khác / Nhân viên</option>
                                        <option value="622">622 - Chi phí nhân công trực tiếp</option>
                                        <option value="154">154 - Chi phí SXKD dở dang</option>
                                        <option value="3341">3341 - Phải trả người lao động</option>
                                    </datalist>

                                    <datalist id="other-code-list">
                                        <option value="811">811 - Chi phí khác</option>
                                        <option value="6421">6421 - Chi phí nhân viên bán hàng</option>
                                        <option value="6422">6422 - Chi phí nhân viên quản lý</option>
                                        <option value="6427">6427 - Chi phí QLDN bằng tiền khác</option>
                                        <option value="622">622 - Chi phí nhân công trực tiếp</option>
                                        <option value="154">154 - Chi phí SXKD dở dang</option>
                                        <option value="3341">3341 - Phải trả người lao động</option>
                                    </datalist>

                                    {/* BẢNG PHÂN BỔ CÔNG TRÌNH */}
                                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                                        <div className="bg-slate-100 px-4 py-3 border-b border-slate-200 flex justify-between items-center">
                                            <h4 className="font-black text-slate-800">CHI TIẾT PHÂN BỔ THEO CÔNG TRÌNH</h4>
                                            <span className="text-xs font-bold text-slate-500 bg-white px-2 py-1 rounded-md border border-slate-200">
                                                {isTechnical ? "Chia đều theo ngày công" : `Tổng tỷ lệ: ${totalRatio}%`}
                                            </span>
                                        </div>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm text-left">
                                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                                                    <tr>
                                                        <th className="py-2 px-4">Công trình</th>
                                                        <th className="py-2 px-4 text-center">Tỷ lệ / Ngày</th>
                                                        <th className="py-2 px-4 text-right text-blue-800">Tổng thu nhập</th>
                                                        <th className="py-2 px-4 text-right text-emerald-800">BHXH (Nợ)</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 font-medium">
                                                    {validAllocs.map((a, idx) => {
                                                        const isRatioMode = !isTechnical && totalRatio > 0;
                                                        let pctLabel = '';
                                                        let sAlloc = 0;
                                                        let bAlloc = 0;
                                                        if (isRatioMode) {
                                                            const r = Number(a.ratio) || 0;
                                                            pctLabel = `${r}%`;
                                                            sAlloc = Math.round((totalOverall * r) / 100);
                                                            bAlloc = Math.round((companyBhxh * r) / 100);
                                                        } else {
                                                            const from = new Date(a.from_date);
                                                            const to = new Date(a.to_date);
                                                            if (to >= from) {
                                                                const diffDays = Math.ceil(Math.abs(to - from) / (1000 * 60 * 60 * 24)) + 1;
                                                                pctLabel = `${diffDays} ngày`;
                                                                const std = paymentModal.globalStandardDays || 26;
                                                                sAlloc = Math.round((totalOverall / std) * diffDays);
                                                                bAlloc = Math.round((companyBhxh / std) * diffDays);
                                                            } else {
                                                                pctLabel = "Lỗi ngày";
                                                            }
                                                        }
                                                        return (
                                                            <tr key={idx} className="hover:bg-slate-50 transition">
                                                                <td className="py-2 px-4 font-bold text-slate-800">{a.project_name}</td>
                                                                <td className="py-2 px-4 text-center">
                                                                    <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-bold text-xs">{pctLabel}</span>
                                                                </td>
                                                                <td className="py-2 px-4 text-right font-black text-blue-600">{formatCurrency(sAlloc)} ₫</td>
                                                                <td className="py-2 px-4 text-right font-black text-emerald-600">{formatCurrency(bAlloc)} ₫</td>
                                                            </tr>
                                                        );
                                                    })}
                                                    <tr className="bg-slate-100 font-black text-slate-900 border-t-2 border-slate-200">
                                                        <td className="py-2 px-4" colSpan={2}>TỔNG CỘNG HẠCH TOÁN</td>
                                                        <td className="py-2 px-4 text-right text-blue-700 text-base">{formatCurrency(totalOverall)} ₫</td>
                                                        <td className="py-2 px-4 text-right text-emerald-700 text-base">{formatCurrency(companyBhxh)} ₫</td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                    
                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="bg-white p-3 border border-slate-200 rounded-xl">
                                            <label className="block text-xs font-bold text-slate-500 mb-1">Người nhận / Đối tượng</label>
                                            <input type="text" value={paymentModal.recipient} onChange={e => setPaymentModal({...paymentModal, recipient: e.target.value})} className="w-full outline-none font-bold text-slate-800 text-sm bg-transparent" />
                                        </div>
                                        <div className="bg-white p-3 border border-slate-200 rounded-xl">
                                            <label className="block text-xs font-bold text-slate-500 mb-1">Ghi chú giao dịch</label>
                                            <input type="text" value={paymentModal.note} onChange={e => setPaymentModal({...paymentModal, note: e.target.value})} className="w-full outline-none font-bold text-slate-800 text-sm bg-transparent" />
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                        
                        <div className="p-4 bg-white border-t border-slate-100 flex justify-end gap-3 shrink-0 rounded-b-2xl">
                            <button onClick={() => setPaymentModal({isOpen: false, empId: null, empName: '', department: '', amount: 0, code: '6427', bhxhCode: '6427', corresponding_account: '3341', otherAdditionsCode: '811', otherAdditionsAccount: '3341', overtimeCode: '6427', overtimeAccount: '3341', recipient: '', note: '', allocations: [{id: Date.now(), project_name: '', from_date: '', to_date: ''}], monthId: null, globalStandardDays: 26, actualSalary: 0, companyBhxh: 0, otherAdditions: 0, overtimePay: 0, remaining: 0})} className="px-6 py-4 font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition">
                                Hủy bỏ
                            </button>
                            <button 
                                disabled={!hasProjects}
                                onClick={handleCreatePaymentTransaction} 
                                className={`px-8 py-4 font-black text-white rounded-xl shadow-lg transition ${hasProjects ? 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-blue-200' : 'bg-slate-300 cursor-not-allowed shadow-none'}`}
                            >
                                TẠO PHIẾU HẠCH TOÁN
                            </button>
                        </div>
                    </div>
                </div>
            );
        })()}

        </>
    );
}

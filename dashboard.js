// SUANDOK NEWS - Admin Usage Dashboard Script
// Layer 1 (newsadmin): Usage N Dashboard (14-Unit Vertical Bar Charts, Thai Buddhist Calendar, Auto-Refresh, Landscape PDF)
// Layer 2 (sepsisadmin): HN & NEWS Score Details (max 2 wrong attempts; 3rd failure locks for 15 minutes)

const ADMIN_PASSCODE = 'newsadmin';
const SESSION_AUTH_KEY = 'suandoknews_admin_authed';

const SEPSIS_PASSCODE = 'sepsisadmin';
const SEPSIS_SESSION_KEY = 'suandoknews_sepsis_authed';
const SEPSIS_LOCK_KEY = 'suandoknews_sepsis_lockout';
const SEPSIS_MAX_ALLOWED_FAILS = 2; // ผิดได้ 2 ครั้ง ผิดเกิน (ครั้งที่ 3) ล็อค 15 นาที
const SEPSIS_LOCKOUT_MS = 15 * 60 * 1000;

const AUTO_REFRESH_MS = 5 * 60 * 1000; // รีเฟรชอัตโนมัติทุก 5 นาที

const SHEET_ID = '1-WUvRxljBV36lhPt28qoI6riCdZgFL4kD0hxystmtDU';
const SHEET_GID = '11227822';

const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

// 14 หน่วยตรวจตาม MPEWS พร้อมสีเฉพาะแต่ละหน่วย (14 สีแยกชัดเจน)
const LOCATION_UNITS = [
    { unit: 'หน่วยที่ 1', color: '#4f46e5', rooms: ['OPD 1', 'OPD 10', 'Telemedicine'] },
    { unit: 'หน่วยที่ 2', color: '#2563eb', rooms: ['OPD 3', 'OPD 4', 'ODS'] },
    { unit: 'หน่วยที่ 3', color: '#0284c7', rooms: ['OPD 6', 'OPD 7', 'Retina'] },
    { unit: 'หน่วยที่ 4', color: '#0d9488', rooms: ['OPD 9', 'OPD 21', 'PCU', 'OPD เฉพาะทางนอกเวลา', 'NCDs'] },
    { unit: 'หน่วยที่ 5', color: '#16a34a', rooms: ['OPD 22', 'OPD 23', 'OPD 26'] },
    { unit: 'หน่วยที่ 6', color: '#65a30d', rooms: ['OPD 101', 'รังสีรักษา', 'Ostomy'] },
    { unit: 'หน่วยที่ 7', color: '#ca8a04', rooms: ['EID complex'] },
    { unit: 'หน่วยที่ 8', color: '#d97706', rooms: ['OPD 27', 'OPD 28', 'OPD 29'] },
    { unit: 'หน่วยผ่าตัดเล็ก', color: '#ea580c', rooms: ['OR Minor ชั้น 3', 'OR Minor ชั้น 10', 'OPD 2'] },
    { unit: 'ฉุกเฉิน', color: '#dc2626', rooms: ['ER', 'OPD นอกเวลา'] },
    { unit: 'สังเกตอาการ', color: '#e11d48', rooms: ['หอผู้ป่วยสังเกตอาการ'] },
    { unit: 'เคมีบำบัด', color: '#7c3aed', rooms: ['ห้องให้ยาเคมีบำบัด', 'OPD 24', 'OPD 110', 'EKG'] },
    { unit: 'บริการแพทย์ฉุกเฉิน', color: '#c026d3', rooms: ['EMS', 'Refer', 'Injection Room', 'Dressing Room', 'CSC', 'จุด Triage'] },
    { unit: 'อื่นๆ', color: '#64748b', rooms: ['อื่นๆ'] }
];

const ROOM_TO_UNIT = new Map();
LOCATION_UNITS.forEach(group => {
    group.rooms.forEach(room => ROOM_TO_UNIT.set(room, group));
});

// Dashboard State
let rawRecords = []; // { date: Date | null, rawLocation: string, unit: string, room: string }
let currentRange = 'all';
let customStartDate = null;
let customEndDate = null;
let selectedUnitFilter = 'ALL';

// Room bar palette inside each unit card (harmonious with SUANDOK NEWS purple-indigo-blue theme)
const ROOM_BAR_PALETTE = ['#a5b4fc', '#60a5fa', '#6366f1', '#7c3aed', '#3b82f6', '#4338ca'];

let unitChartInstances = [];
let autoRefreshTimer = null;
let lastFetchedAt = 0;

// Layer 2 (Sepsis Admin) State
let sepsisRecords = [];
let sepsisSearchQuery = '';
let sepsisUnitFilter = 'ALL';
let sepsisScoreFilter = 'ALL';
let sepsisPage = 1;
const SEPSIS_PAGE_SIZE = 50;
let lockoutTimerInterval = null;

if (typeof Chart !== 'undefined' && typeof ChartDataLabels !== 'undefined') {
    Chart.register(ChartDataLabels);
}

// ============= NORMALIZE LOCATION NAMES =============
function normalizeLocation(rawInput) {
    let raw = String(rawInput || '').trim();
    if (!raw || raw === '-') {
        return { unit: 'อื่นๆ', room: 'อื่นๆ' };
    }

    if (raw.startsWith('อื่นๆ:')) {
        const extracted = raw.slice('อื่นๆ:'.length).trim();
        if (!extracted) return { unit: 'อื่นๆ', room: 'อื่นๆ' };
        raw = extracted;
    }

    if (ROOM_TO_UNIT.has(raw)) {
        return { unit: ROOM_TO_UNIT.get(raw).unit, room: raw };
    }
    if (raw.startsWith('อื่นๆ')) {
        return { unit: 'อื่นๆ', room: 'อื่นๆ' };
    }

    const lower = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    const compact = lower.replace(/\s+/g, '');

    for (const [room, group] of ROOM_TO_UNIT.entries()) {
        if (room.toLowerCase() === lower || room.toLowerCase().replace(/\s+/g, '') === compact) {
            return { unit: group.unit, room };
        }
    }

    const opdMatch = lower.match(/^(?:opd|od|opf|ops)\s*(\d+)$/i);
    if (opdMatch) {
        const candidate = `OPD ${opdMatch[1]}`;
        if (ROOM_TO_UNIT.has(candidate)) {
            return { unit: ROOM_TO_UNIT.get(candidate).unit, room: candidate };
        }
    }
    if (/^\d{1,3}$/.test(compact)) {
        const candidate = `OPD ${compact}`;
        if (ROOM_TO_UNIT.has(candidate)) {
            return { unit: ROOM_TO_UNIT.get(candidate).unit, room: candidate };
        }
    }

    if (lower.includes('เฉพาะทางนอกเวลา')) return { unit: 'หน่วยที่ 4', room: 'OPD เฉพาะทางนอกเวลา' };
    if (lower.includes('นอกเวลา')) return { unit: 'ฉุกเฉิน', room: 'OPD นอกเวลา' };
    if (compact.includes('triage') || compact.includes('triave') || lower.includes('คัดกรอง')) return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'จุด Triage' };
    if (compact === 'ems' || lower.startsWith('ems ')) return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'EMS' };
    if (compact === 'er' || lower === 'ห้องฉุกเฉิน') return { unit: 'ฉุกเฉิน', room: 'ER' };
    if (compact.includes('eid')) return { unit: 'หน่วยที่ 7', room: 'EID complex' };
    if (compact === 'pcu') return { unit: 'หน่วยที่ 4', room: 'PCU' };
    if (compact === 'csc') return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'CSC' };
    if (compact === 'ods') return { unit: 'หน่วยที่ 2', room: 'ODS' };
    if (compact === 'ekg') return { unit: 'เคมีบำบัด', room: 'EKG' };
    if (compact === 'ncds' || compact === 'ncd') return { unit: 'หน่วยที่ 4', room: 'NCDs' };
    if (compact.includes('telemed')) return { unit: 'หน่วยที่ 1', room: 'Telemedicine' };
    if (compact.includes('retina')) return { unit: 'หน่วยที่ 3', room: 'Retina' };
    if (compact.includes('ostomy')) return { unit: 'หน่วยที่ 6', room: 'Ostomy' };
    if (lower.includes('รังสี')) return { unit: 'หน่วยที่ 6', room: 'รังสีรักษา' };
    if (lower.includes('เคมีบำบัด') || compact.includes('chemo')) return { unit: 'เคมีบำบัด', room: 'ห้องให้ยาเคมีบำบัด' };
    if (lower.includes('สังเกตอาการ') || compact.includes('obs')) return { unit: 'สังเกตอาการ', room: 'หอผู้ป่วยสังเกตอาการ' };
    if (lower.includes('injection')) return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'Injection Room' };
    if (lower.includes('dressing')) return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'Dressing Room' };
    if (lower.includes('refer')) return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'Refer' };

    return { unit: 'อื่นๆ', room: 'อื่นๆ' };
}

// ============= GOOGLE SHEET QUERY HELPER =============
function parseGvizDate(cell) {
    if (!cell) return null;
    if (typeof cell.v === 'string' && cell.v.startsWith('Date(')) {
        const parts = cell.v.slice(5, -1).split(',').map(Number);
        if (parts.length >= 3) {
            return new Date(parts[0], parts[1], parts[2], parts[3] || 0, parts[4] || 0, parts[5] || 0);
        }
    }
    const rawStr = cell.f || cell.v;
    if (!rawStr) return null;
    const d = new Date(rawStr);
    return isNaN(d.getTime()) ? null : d;
}

function getCellText(cell) {
    if (!cell) return '';
    if (cell.f !== undefined && cell.f !== null && String(cell.f).trim() !== '') return String(cell.f).trim();
    if (cell.v !== undefined && cell.v !== null) return String(cell.v).trim();
    return '';
}

function fetchGvizJsonp(tqQuery) {
    return new Promise((resolve, reject) => {
        const cbName = '__newsGvizCb_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
        const script = document.createElement('script');
        const timeout = setTimeout(() => {
            cleanup();
            reject(new Error('หมดเวลาเชื่อมต่อ Google Sheet'));
        }, 20000);

        function cleanup() {
            clearTimeout(timeout);
            delete window[cbName];
            if (script.parentNode) script.parentNode.removeChild(script);
        }

        window[cbName] = (response) => {
            cleanup();
            if (!response || response.status === 'error') {
                reject(new Error('ไม่สามารถอ่านข้อมูลจาก Google Sheet ได้'));
                return;
            }
            resolve(response);
        };

        script.onerror = () => {
            cleanup();
            reject(new Error('ไม่สามารถโหลดข้อมูลจาก Google Sheet ได้'));
        };

        const tq = encodeURIComponent(tqQuery);
        script.src = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json;responseHandler:${cbName}&tq=${tq}&gid=${SHEET_GID}`;
        document.body.appendChild(script);
    });
}

async function queryGoogleSheet(tqQuery) {
    try {
        const tq = encodeURIComponent(tqQuery);
        const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&tq=${tq}&gid=${SHEET_GID}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const jsonMatch = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]+)\);?\s*$/);
        if (!jsonMatch) throw new Error('Invalid gviz response');
        return JSON.parse(jsonMatch[1]);
    } catch (fetchErr) {
        return await fetchGvizJsonp(tqQuery);
    }
}

// ============= LAYER 1: FETCH USAGE N ONLY (NO HN) =============
async function fetchSheetData(silent = false) {
    if (!silent) showStatus('กำลังดึงข้อมูลจาก Google Sheet...', false);
    const refreshBtn = document.getElementById('btn-refresh');
    if (refreshBtn) refreshBtn.disabled = true;

    try {
        // Select ONLY Timestamp (A) and Location (B) — never fetch HN (C) in Layer 1
        const gviz = await queryGoogleSheet('SELECT A, B');
        const rows = (gviz && gviz.table && gviz.table.rows) ? gviz.table.rows : [];
        rawRecords = [];

        rows.forEach(r => {
            const c0 = r.c && r.c[0];
            const c1 = r.c && r.c[1];
            const date = parseGvizDate(c0);
            const rawLoc = c1 ? (c1.v !== null && c1.v !== undefined ? String(c1.v) : '') : '';
            if (!date && !rawLoc.trim()) return;
            const norm = normalizeLocation(rawLoc);
            rawRecords.push({
                date,
                rawLocation: rawLoc.trim(),
                unit: norm.unit,
                room: norm.room
            });
        });

        lastFetchedAt = Date.now();
        hideStatus();
        const nowStr = new Date().toLocaleString('th-TH', {
            year: 'numeric', month: 'short', day: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
        document.getElementById('last-updated-text').textContent = `อัปเดตล่าสุด: ${nowStr} · ข้อมูลทั้งหมด ${rawRecords.length.toLocaleString('th-TH')} รายการ`;
        document.getElementById('report-generated-at').textContent = nowStr;

        renderDashboard();

        // If Layer 2 is unlocked, refresh it silently too
        if (sessionStorage.getItem(SEPSIS_SESSION_KEY) === '1') {
            fetchSepsisData(true);
        }
    } catch (err) {
        console.error(err);
        showStatus(`เกิดข้อผิดพลาดในการดึงข้อมูลจาก Google Sheet: ${err.message}`, true);
    } finally {
        if (refreshBtn) refreshBtn.disabled = false;
    }
}

function showStatus(msg, isError) {
    const el = document.getElementById('status-banner');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', Boolean(isError));
    el.hidden = false;
}

function hideStatus() {
    const el = document.getElementById('status-banner');
    if (el) el.hidden = true;
}

// ============= DATE FILTERING & AGGREGATION =============
function getDateBounds() {
    const now = new Date();
    if (currentRange === 'today') {
        return {
            start: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0),
            end: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
        };
    }
    if (currentRange === 'this_month') {
        return {
            start: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0),
            end: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
        };
    }
    if (currentRange === 'last_30') {
        return {
            start: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0),
            end: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
        };
    }
    if (currentRange === 'last_7') {
        return {
            start: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0),
            end: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
        };
    }
    if (currentRange === 'custom') {
        return {
            start: customStartDate ? new Date(customStartDate + 'T00:00:00') : null,
            end: customEndDate ? new Date(customEndDate + 'T23:59:59.999') : null
        };
    }
    return { start: null, end: null };
}

function filterByDateRange(records) {
    const { start, end } = getDateBounds();
    if (!start && !end) return records;
    return records.filter(rec => {
        if (!rec.date) return false;
        if (start && rec.date < start) return false;
        if (end && rec.date > end) return false;
        return true;
    });
}

function formatIsoToThaiBE(isoStr) {
    if (!isoStr) return '';
    const parts = isoStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return isoStr;
    const [y, m, d] = parts;
    return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y + 543}`;
}

function getPeriodLabelText(records) {
    if (currentRange === 'today') return 'ช่วงข้อมูล: วันนี้';
    if (currentRange === 'this_month') return 'ช่วงข้อมูล: เดือนนี้';
    if (currentRange === 'last_30') return 'ช่วงข้อมูล: 30 วันล่าสุด';
    if (currentRange === 'last_7') return 'ช่วงข้อมูล: 7 วันล่าสุด';
    if (currentRange === 'custom') {
        const s = customStartDate ? formatIsoToThaiBE(customStartDate) : 'เริ่มต้น';
        const e = customEndDate ? formatIsoToThaiBE(customEndDate) : 'ปัจจุบัน';
        return `ช่วงข้อมูล: ${s} ถึง ${e}`;
    }
    const dated = records.map(r => r.date).filter(Boolean).sort((a, b) => a - b);
    if (dated.length >= 2) {
        const fmt = d => d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
        return `ช่วงข้อมูลทั้งหมด (${fmt(dated[0])} – ${fmt(dated[dated.length - 1])})`;
    }
    return 'ช่วงข้อมูล: ทั้งหมด';
}

function aggregateCounts(records) {
    const unitCounts = new Map();
    const roomCounts = new Map();

    LOCATION_UNITS.forEach(group => {
        unitCounts.set(group.unit, 0);
        group.rooms.forEach(room => roomCounts.set(room, 0));
    });

    records.forEach(rec => {
        unitCounts.set(rec.unit, (unitCounts.get(rec.unit) || 0) + 1);
        roomCounts.set(rec.room, (roomCounts.get(rec.room) || 0) + 1);
    });

    return { unitCounts, roomCounts };
}

// ============= RENDERING =============
function renderDashboard() {
    const records = filterByDateRange(rawRecords);
    const { unitCounts, roomCounts } = aggregateCounts(records);
    const totalN = records.length;

    document.getElementById('report-period-label').textContent = getPeriodLabelText(records);

    const activeUnits = LOCATION_UNITS.filter(g => (unitCounts.get(g.unit) || 0) > 0).length;
    let activeRooms = 0;
    roomCounts.forEach(v => { if (v > 0) activeRooms++; });

    let topUnit = '-';
    let topUnitN = 0;
    LOCATION_UNITS.forEach(g => {
        const n = unitCounts.get(g.unit) || 0;
        if (n > topUnitN) {
            topUnitN = n;
            topUnit = g.unit;
        }
    });

    document.getElementById('kpi-total-n').textContent = totalN.toLocaleString('th-TH');
    document.getElementById('kpi-active-units').textContent = activeUnits.toLocaleString('th-TH');
    document.getElementById('kpi-active-rooms').textContent = activeRooms.toLocaleString('th-TH');
    document.getElementById('kpi-top-unit').textContent = topUnit;
    document.getElementById('kpi-top-unit-n').textContent = `N = ${topUnitN.toLocaleString('th-TH')} ครั้ง`;

    renderUnitCardsGrid(unitCounts, roomCounts);
    renderSummaryTable(roomCounts, totalN);

    if (sessionStorage.getItem(SEPSIS_SESSION_KEY) === '1') {
        sepsisPage = 1;
        renderSepsisTable();
    }
}

const SPARKLE_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M11 2c.3 4.8 1.9 6.4 6.7 6.7-4.8.3-6.4 1.9-6.7 6.7-.3-4.8-1.9-6.4-6.7-6.7C9.1 8.4 10.7 6.8 11 2Z"/>
    <circle cx="18.5" cy="17.5" r="1.5"/>
    <circle cx="5.5" cy="18.5" r="1.1"/>
</svg>`;

const zeroMidLabelPlugin = {
    id: 'zeroMidLabel',
    afterDatasetsDraw(chart) {
        const { ctx, chartArea } = chart;
        if (!chartArea) return;
        const meta = chart.getDatasetMeta(0);
        const data = chart.data.datasets[0].data || [];
        const midY = chartArea.top + (chartArea.bottom - chartArea.top) * 0.45;

        ctx.save();
        ctx.font = '700 18px Sarabun, sans-serif';
        ctx.fillStyle = '#4338ca';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        meta.data.forEach((barEl, i) => {
            if (Number(data[i]) === 0) {
                ctx.fillText('0', barEl.x, midY);
            }
        });
        ctx.restore();
    }
};

function renderUnitCardsGrid(unitCounts, roomCounts) {
    unitChartInstances.forEach(ch => { try { ch.destroy(); } catch {} });
    unitChartInstances = [];

    const grid = document.getElementById('unit-cards-grid');
    if (!grid) return;

    const unitsToShow = LOCATION_UNITS.filter(g => selectedUnitFilter === 'ALL' || g.unit === selectedUnitFilter);

    grid.innerHTML = unitsToShow.map((group, idx) => {
        const unitN = unitCounts.get(group.unit) || 0;
        const isFilled = idx % 2 === 0;
        const isWide = selectedUnitFilter === 'ALL' && group.rooms.length >= 5;
        const legendHtml = group.rooms.map((room, rIdx) => {
            const c = ROOM_BAR_PALETTE[rIdx % ROOM_BAR_PALETTE.length];
            return `<span class="unit-room-legend-item"><span class="unit-room-dot" style="background:${c};"></span><span>${escapeHtml(room)}</span></span>`;
        }).join('');

        return `
            <article class="unit-card-block${isWide ? ' is-wide' : ''}">
                <div class="unit-pill-header ${isFilled ? 'is-filled' : 'is-outline'}">
                    <span class="unit-pill-sparkle">${SPARKLE_SVG}</span>
                    <span>${escapeHtml(group.unit)}</span>
                    <span class="unit-pill-total">N = ${unitN.toLocaleString('th-TH')}</span>
                </div>
                <div class="unit-chart-box">
                    <div class="unit-room-legend">${legendHtml}</div>
                    <div class="unit-canvas-wrap">
                        <canvas id="unit-card-canvas-${idx}"></canvas>
                    </div>
                </div>
            </article>
        `;
    }).join('');
    unitsToShow.forEach((group, idx) => {
        const canvas = document.getElementById(`unit-card-canvas-${idx}`);
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const values = group.rooms.map(room => roomCounts.get(room) || 0);
        const colors = group.rooms.map((_, rIdx) => ROOM_BAR_PALETTE[rIdx % ROOM_BAR_PALETTE.length]);
        const maxVal = Math.max(0, ...values);
        const allZero = maxVal === 0;

        const yScale = allZero
            ? {
                beginAtZero: true,
                max: 100,
                grid: { color: '#e2e8f0' },
                ticks: { stepSize: 20, color: '#64748b', font: { family: 'Sarabun', size: 11 } }
            }
            : {
                beginAtZero: true,
                suggestedMax: Math.max(4, Math.ceil(maxVal * 1.2)),
                grid: { color: '#e2e8f0' },
                ticks: {
                    precision: 0,
                    color: '#64748b',
                    font: { family: 'Sarabun', size: 11 },
                    callback: (val) => Number(val).toLocaleString('th-TH')
                }
            };

        const chart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: group.rooms,
                datasets: [{
                    label: 'จำนวนการประเมิน (N)',
                    data: values,
                    backgroundColor: colors,
                    borderRadius: { topLeft: 10, topRight: 10 },
                    maxBarThickness: group.rooms.length <= 2 ? 72 : 56
                }]
            },
            plugins: [zeroMidLabelPlugin],
            options: {
                indexAxis: 'x',
                responsive: true,
                maintainAspectRatio: false,
                animation: { duration: 280 },
                layout: { padding: { top: 22, right: 8, left: 2, bottom: 2 } },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (c) => ` N = ${c.raw.toLocaleString('th-TH')} ครั้ง`
                        }
                    },
                    datalabels: {
                        anchor: 'end',
                        align: 'top',
                        offset: 3,
                        color: '#0f172a',
                        font: { family: 'Sarabun', weight: 'bold', size: 12 },
                        display: (c) => Number(c.dataset.data[c.dataIndex]) > 0,
                        formatter: (val) => val.toLocaleString('th-TH')
                    }
                },
                scales: {
                    y: yScale,
                    x: {
                        grid: { display: false },
                        ticks: {
                            color: '#1e293b',
                            font: { family: 'Sarabun', size: 11, weight: '700' },
                            maxRotation: group.rooms.length >= 4 ? 22 : 0,
                            minRotation: 0,
                            autoSkip: false
                        }
                    }
                }
            }
        });

        unitChartInstances.push(chart);
    });
}

// Summary Table: Individual rooms directly (no merged subtotal rows)
function renderSummaryTable(roomCounts, totalN) {
    const tbody = document.getElementById('summary-table-body');
    const rowsHtml = [];

    LOCATION_UNITS.forEach(group => {
        if (selectedUnitFilter !== 'ALL' && group.unit !== selectedUnitFilter) return;
        group.rooms.forEach(room => {
            const rN = roomCounts.get(room) || 0;
            const pct = totalN > 0 ? ((rN / totalN) * 100).toFixed(1) : '0.0';
            rowsHtml.push(`
                <tr class="${rN === 0 ? 'row-zero' : ''}">
                    <td>
                        <span class="unit-tag-cell">
                            <span class="legend-dot" style="background:${group.color};"></span>
                            <span>${group.unit}</span>
                        </span>
                    </td>
                    <td><strong>${room}</strong></td>
                    <td style="text-align:right;">
                        <span class="n-pill${rN === 0 ? ' is-zero' : ''}" style="background:${group.color};">${rN.toLocaleString('th-TH')}</span>
                    </td>
                    <td style="text-align:right; font-weight:700;">${pct}%</td>
                </tr>
            `);
        });
    });

    tbody.innerHTML = rowsHtml.join('');
    document.getElementById('table-total-n').textContent = totalN.toLocaleString('th-TH');
}

// ============= PDF EXPORT (Thai Buddhist Date Filename, Landscape A4) =============
function buildThaiPdfFilename() {
    const now = new Date();
    const day = now.getDate();
    const monthName = THAI_MONTHS[now.getMonth()];
    const buddhistYear = now.getFullYear() + 543;
    return `สถิติการใช้งาน SUANDOK NEWS ประจำวันที่ ${day} เดือน${monthName} ปี พ.ศ.${buddhistYear}.pdf`;
}

async function exportDashboardPDF() {
    const btn = document.getElementById('btn-export-pdf');
    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'กำลังสร้างไฟล์ PDF...';

    try {
        if (typeof window.jspdf === 'undefined' || typeof html2canvas === 'undefined') {
            window.print();
            return;
        }

        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' });
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const margin = 10;
        const usableWidth = pageWidth - margin * 2;
        const usableHeight = pageHeight - margin * 2;

        const reportRoot = document.getElementById('report-content');
        const sections = Array.from(reportRoot.children);

        const noPrintEls = reportRoot.querySelectorAll('.no-print');
        noPrintEls.forEach(el => { el.dataset.prevDisplay = el.style.display; el.style.display = 'none'; });

        let cursorY = margin;

        async function addCanvasBlock(canvas, gapAfter = 4) {
            const imgWidth = usableWidth;
            const imgHeight = (canvas.height * imgWidth) / canvas.width;

            if (imgHeight <= usableHeight && cursorY + imgHeight > pageHeight - margin) {
                pdf.addPage();
                cursorY = margin;
            }

            if (imgHeight <= usableHeight) {
                pdf.addImage(canvas.toDataURL('image/jpeg', 0.93), 'JPEG', margin, cursorY, imgWidth, imgHeight, undefined, 'FAST');
                cursorY += imgHeight + gapAfter;
            } else {
                if (cursorY > margin) {
                    pdf.addPage();
                    cursorY = margin;
                }
                const pxPerMm = canvas.width / imgWidth;
                const sliceHeightPx = Math.floor(usableHeight * pxPerMm);
                let offsetY = 0;

                while (offsetY < canvas.height) {
                    const currentSlicePx = Math.min(sliceHeightPx, canvas.height - offsetY);
                    const sliceCanvas = document.createElement('canvas');
                    sliceCanvas.width = canvas.width;
                    sliceCanvas.height = currentSlicePx;
                    const sCtx = sliceCanvas.getContext('2d');
                    sCtx.fillStyle = '#ffffff';
                    sCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
                    sCtx.drawImage(canvas, 0, offsetY, canvas.width, currentSlicePx, 0, 0, canvas.width, currentSlicePx);

                    const sliceMm = currentSlicePx / pxPerMm;
                    pdf.addImage(sliceCanvas.toDataURL('image/jpeg', 0.93), 'JPEG', margin, cursorY, imgWidth, sliceMm, undefined, 'FAST');

                    offsetY += currentSlicePx;
                    if (offsetY < canvas.height) {
                        pdf.addPage();
                        cursorY = margin;
                    } else {
                        cursorY += sliceMm + gapAfter;
                    }
                }
            }
        }

        for (let i = 0; i < sections.length; i++) {
            const sec = sections[i];

            if (sec.classList.contains('unit-charts-section')) {
                const cards = Array.from(sec.querySelectorAll('.unit-card-block'));
                const gapMm = 4;
                const colWidth = (usableWidth - gapMm * 2) / 3;

                const rows = [];
                let curRow = [];
                let curCols = 0;
                cards.forEach(card => {
                    const span = card.classList.contains('is-wide') ? 2 : 1;
                    if (curCols + span > 3) {
                        rows.push(curRow);
                        curRow = [];
                        curCols = 0;
                    }
                    curRow.push({ card, span });
                    curCols += span;
                });
                if (curRow.length > 0) rows.push(curRow);

                for (const row of rows) {
                    const captured = [];
                    let maxRowH = 0;
                    for (const item of row) {
                        const c = await html2canvas(item.card, {
                            scale: 2,
                            useCORS: true,
                            backgroundColor: '#f1f5f9',
                            logging: false
                        });
                        const wMm = item.span === 2 ? colWidth * 2 + gapMm : colWidth;
                        const hMm = (c.height * wMm) / c.width;
                        maxRowH = Math.max(maxRowH, hMm);
                        captured.push({ canvas: c, wMm, hMm });
                    }

                    if (cursorY + maxRowH > pageHeight - margin) {
                        pdf.addPage();
                        cursorY = margin;
                    }

                    let cursorX = margin;
                    captured.forEach(item => {
                        pdf.addImage(item.canvas.toDataURL('image/jpeg', 0.93), 'JPEG', cursorX, cursorY, item.wMm, item.hMm, undefined, 'FAST');
                        cursorX += item.wMm + gapMm;
                    });
                    cursorY += maxRowH + 5;
                }
                continue;
            }

            const canvas = await html2canvas(sec, {
                scale: 2,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false
            });
            await addCanvasBlock(canvas, 4);
        }

        noPrintEls.forEach(el => {
            el.style.display = el.dataset.prevDisplay || '';
            delete el.dataset.prevDisplay;
        });

        pdf.save(buildThaiPdfFilename());
    } catch (err) {
        console.error('PDF export error:', err);
        alert('ไม่สามารถสร้างไฟล์ PDF อัตโนมัติได้ ระบบจะเปิดหน้าต่างพิมพ์เป็น PDF แทน');
        window.print();
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
    }
}

// ============= LAYER 2: SEPSIS ADMIN (HN & NEWS SCORES, LOCKOUT PROTECTION) =============
function getSepsisLockState() {
    try {
        const parsed = JSON.parse(localStorage.getItem(SEPSIS_LOCK_KEY) || '{}');
        return {
            fails: Number(parsed.fails) || 0,
            lockedUntil: Number(parsed.lockedUntil) || 0
        };
    } catch {
        return { fails: 0, lockedUntil: 0 };
    }
}

function saveSepsisLockState(stateObj) {
    try {
        localStorage.setItem(SEPSIS_LOCK_KEY, JSON.stringify(stateObj));
    } catch (err) {
        console.warn('Unable to persist lockout state:', err);
    }
}

function updateSepsisLockoutUI() {
    const lockState = getSepsisLockState();
    const now = Date.now();
    const pwInput = document.getElementById('sepsis-password');
    const submitBtn = document.getElementById('btn-sepsis-unlock');
    const lockBanner = document.getElementById('sepsis-lockout-banner');
    const errEl = document.getElementById('sepsis-error');

    if (lockState.lockedUntil > now) {
        const remainingSec = Math.ceil((lockState.lockedUntil - now) / 1000);
        const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
        const secs = String(remainingSec % 60).padStart(2, '0');
        if (pwInput) pwInput.disabled = true;
        if (submitBtn) submitBtn.disabled = true;
        if (errEl) errEl.hidden = true;
        if (lockBanner) {
            lockBanner.textContent = `🔒 กรอกรหัสผ่านผิดเกิน 2 ครั้ง ระบบล็อคการเข้าถึงชั่วคราว เหลือเวลา ${mins}:${secs} นาที`;
            lockBanner.hidden = false;
        }
        if (!lockoutTimerInterval) {
            lockoutTimerInterval = setInterval(updateSepsisLockoutUI, 1000);
        }
        return true;
    }

    if (lockoutTimerInterval) {
        clearInterval(lockoutTimerInterval);
        lockoutTimerInterval = null;
    }
    if (lockState.lockedUntil > 0 && lockState.lockedUntil <= now) {
        saveSepsisLockState({ fails: 0, lockedUntil: 0 });
    }
    if (pwInput) pwInput.disabled = false;
    if (submitBtn) submitBtn.disabled = false;
    if (lockBanner) lockBanner.hidden = true;
    return false;
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function getNewsRiskMeta(score) {
    if (score === null || isNaN(score)) return { cls: 'is-low', label: 'ไม่ระบุ' };
    if (score >= 7) return { cls: 'is-high', label: 'Emergent (ฉุกเฉิน)' };
    if (score >= 5) return { cls: 'is-orange', label: 'Urgent (เร่งด่วน)' };
    if (score >= 3) return { cls: 'is-medium', label: 'Less Urgent (เร่งด่วนน้อย)' };
    return { cls: 'is-low', label: 'Non Urgent (ไม่เร่งด่วน)' };
}

async function fetchSepsisData(silent = false) {
    const metaEl = document.getElementById('sepsis-meta-text');
    if (!silent && metaEl) metaEl.textContent = 'กำลังดึงข้อมูล HN และรายละเอียดคะแนนจาก Google Sheet...';

    try {
        // Fetch A (Timestamp), B (Location), C (HN), D (NEWS Score), E (Recorded Time) ONLY after sepsisadmin auth
        const gviz = await queryGoogleSheet('SELECT A, B, C, D, E');
        const rows = (gviz && gviz.table && gviz.table.rows) ? gviz.table.rows : [];
        sepsisRecords = [];

        rows.forEach(r => {
            const cells = r.c || [];
            const date = parseGvizDate(cells[0]);
            const rawLoc = getCellText(cells[1]);
            const hn = getCellText(cells[2]);
            if (!date && !hn && !rawLoc) return;

            const norm = normalizeLocation(rawLoc);
            const scoreRaw = getCellText(cells[3]);
            const scoreNum = parseInt(scoreRaw, 10);

            sepsisRecords.push({
                date,
                dateText: date ? date.toLocaleString('th-TH', { year: '2-digit', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : (getCellText(cells[4]) || '-'),
                hn: hn || '-',
                rawLocation: rawLoc || '-',
                unit: norm.unit,
                room: norm.room,
                unitColor: (ROOM_TO_UNIT.get(norm.room) || { color: '#64748b' }).color,
                totalScore: isNaN(scoreNum) ? null : scoreNum,
                totalScoreText: scoreRaw || '-',
                recordedTime: getCellText(cells[4]) || '-'
            });
        });

        // Newest first
        sepsisRecords.sort((a, b) => (b.date ? b.date.getTime() : 0) - (a.date ? a.date.getTime() : 0));

        if (metaEl) {
            metaEl.textContent = `โหลดข้อมูลสำเร็จ ${sepsisRecords.length.toLocaleString('th-TH')} รายการ (แสดงตามช่วงวันที่ที่เลือกด้านบน)`;
        }
        sepsisPage = 1;
        renderSepsisTable();
    } catch (err) {
        console.error(err);
        if (metaEl) metaEl.textContent = `ไม่สามารถดึงข้อมูล HN และคะแนนได้: ${err.message}`;
    }
}

function getFilteredSepsisRecords() {
    let list = filterByDateRange(sepsisRecords);
    const q = sepsisSearchQuery.trim().toLowerCase();

    if (sepsisUnitFilter !== 'ALL') {
        list = list.filter(r => r.unit === sepsisUnitFilter);
    }
    if (sepsisScoreFilter === 'high') {
        list = list.filter(r => r.totalScore !== null && r.totalScore >= 7);
    } else if (sepsisScoreFilter === 'orange') {
        list = list.filter(r => r.totalScore !== null && r.totalScore >= 5 && r.totalScore <= 6);
    } else if (sepsisScoreFilter === 'medium') {
        list = list.filter(r => r.totalScore !== null && r.totalScore >= 3 && r.totalScore <= 4);
    } else if (sepsisScoreFilter === 'low') {
        list = list.filter(r => r.totalScore !== null && r.totalScore <= 2);
    }
    if (q) {
        list = list.filter(r =>
            r.hn.toLowerCase().includes(q) ||
            r.room.toLowerCase().includes(q) ||
            r.unit.toLowerCase().includes(q) ||
            r.rawLocation.toLowerCase().includes(q)
        );
    }
    return list;
}

function renderSepsisTable() {
    const filtered = getFilteredSepsisRecords();
    const totalPages = Math.max(1, Math.ceil(filtered.length / SEPSIS_PAGE_SIZE));
    if (sepsisPage > totalPages) sepsisPage = totalPages;
    const highCount = filtered.filter(r => r.totalScore !== null && r.totalScore >= 7).length;
    const orangeCount = filtered.filter(r => r.totalScore !== null && r.totalScore >= 5 && r.totalScore <= 6).length;
    const mediumCount = filtered.filter(r => r.totalScore !== null && r.totalScore >= 3 && r.totalScore <= 4).length;

    document.getElementById('sepsis-count-shown').textContent = filtered.length.toLocaleString('th-TH');
    document.getElementById('sepsis-count-high').textContent = highCount.toLocaleString('th-TH');
    document.getElementById('sepsis-count-orange').textContent = orangeCount.toLocaleString('th-TH');
    document.getElementById('sepsis-count-medium').textContent = mediumCount.toLocaleString('th-TH');

    const startIdx = (sepsisPage - 1) * SEPSIS_PAGE_SIZE;
    const pageRows = filtered.slice(startIdx, startIdx + SEPSIS_PAGE_SIZE);
    const tbody = document.getElementById('sepsis-table-body');

    if (pageRows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:28px; color:#64748b;">ไม่พบข้อมูลตามเงื่อนไขที่ค้นหา</td></tr>';
    } else {
        tbody.innerHTML = pageRows.map(r => {
            const risk = getNewsRiskMeta(r.totalScore);
            return `
                <tr>
                    <td style="white-space:nowrap;">${escapeHtml(r.dateText)}</td>
                    <td class="hn-code">${escapeHtml(r.hn)}</td>
                    <td>
                        <span class="unit-tag-cell">
                            <span class="legend-dot" style="background:${r.unitColor};"></span>
                            <span>${escapeHtml(r.unit)}</span>
                        </span>
                    </td>
                    <td><strong>${escapeHtml(r.room)}</strong></td>
                    <td style="text-align:center;"><span class="news-score-pill ${risk.cls}">${escapeHtml(r.totalScoreText)}</span></td>
                    <td><span class="risk-label-badge ${risk.cls}">${risk.label}</span></td>
                    <td style="white-space:nowrap; color:#64748b;">${escapeHtml(r.recordedTime)}</td>
                </tr>
            `;
        }).join('');
    }

    document.getElementById('sepsis-page-info').textContent = `หน้า ${sepsisPage} / ${totalPages} (${filtered.length.toLocaleString('th-TH')} รายการ)`;
    document.getElementById('btn-sepsis-prev').disabled = sepsisPage <= 1;
    document.getElementById('btn-sepsis-next').disabled = sepsisPage >= totalPages;
}

function unlockSepsisPanel() {
    document.getElementById('sepsis-gate-card').hidden = true;
    document.getElementById('sepsis-panel').hidden = false;
    fetchSepsisData(false);
}

function lockSepsisPanel() {
    sessionStorage.removeItem(SEPSIS_SESSION_KEY);
    sepsisRecords = [];
    document.getElementById('sepsis-table-body').innerHTML = '';
    document.getElementById('sepsis-panel').hidden = true;
    document.getElementById('sepsis-gate-card').hidden = false;
    const pw = document.getElementById('sepsis-password');
    if (pw) pw.value = '';
    updateSepsisLockoutUI();
}

// ============= AUTO-REFRESH & AUTH INIT =============
function startAutoRefresh() {
    stopAutoRefresh();
    autoRefreshTimer = setInterval(() => {
        if (!document.hidden && sessionStorage.getItem(SESSION_AUTH_KEY) === '1') {
            fetchSheetData(true);
        }
    }, AUTO_REFRESH_MS);
}

function stopAutoRefresh() {
    if (autoRefreshTimer) {
        clearInterval(autoRefreshTimer);
        autoRefreshTimer = null;
    }
}

function populateUnitDropdowns() {
    ['unit-filter-select', 'sepsis-filter-unit'].forEach(id => {
        const sel = document.getElementById(id);
        if (!sel) return;
        LOCATION_UNITS.forEach(group => {
            const opt = document.createElement('option');
            opt.value = group.unit;
            opt.textContent = group.unit;
            sel.appendChild(opt);
        });
    });
}

function unlockDashboard() {
    document.getElementById('login-gate').hidden = true;
    document.getElementById('dashboard-app').hidden = false;
    fetchSheetData(false);
    startAutoRefresh();
    updateSepsisLockoutUI();
    if (sessionStorage.getItem(SEPSIS_SESSION_KEY) === '1') {
        unlockSepsisPanel();
    }
}

function lockDashboard() {
    stopAutoRefresh();
    lockSepsisPanel();
    sessionStorage.removeItem(SESSION_AUTH_KEY);
    document.getElementById('dashboard-app').hidden = true;
    document.getElementById('login-gate').hidden = false;
    const pw = document.getElementById('admin-password');
    if (pw) {
        pw.value = '';
        pw.focus();
    }
}

// ============= THAI BUDDHIST CALENDAR PICKER (DD/MM/พ.ศ.) =============
let thaiCalTarget = null; // 'start' | 'end'
let thaiCalYear = new Date().getFullYear();
let thaiCalMonth = new Date().getMonth();

function setThaiDateField(which, isoVal) {
    const inputEl = document.getElementById(which === 'start' ? 'date-start' : 'date-end');
    const dispEl = document.getElementById(which === 'start' ? 'date-start-display' : 'date-end-display');
    if (inputEl) inputEl.value = isoVal || '';
    if (dispEl) {
        if (isoVal) {
            dispEl.textContent = formatIsoToThaiBE(isoVal);
            dispEl.classList.remove('thai-date-placeholder');
        } else {
            dispEl.textContent = 'วว/ดด/พ.ศ.';
            dispEl.classList.add('thai-date-placeholder');
        }
    }
}

function closeThaiCalendar() {
    const pop = document.getElementById('thai-cal-popover');
    if (pop) pop.hidden = true;
    document.getElementById('date-start-btn')?.classList.remove('is-open');
    document.getElementById('date-end-btn')?.classList.remove('is-open');
    thaiCalTarget = null;
}

function renderThaiCalendar() {
    const monthSel = document.getElementById('thai-cal-month');
    const yearSel = document.getElementById('thai-cal-year');
    const daysEl = document.getElementById('thai-cal-days');
    if (!monthSel || !yearSel || !daysEl) return;

    monthSel.value = String(thaiCalMonth);
    yearSel.value = String(thaiCalYear);

    const firstDow = new Date(thaiCalYear, thaiCalMonth, 1).getDay();
    const daysInMonth = new Date(thaiCalYear, thaiCalMonth + 1, 0).getDate();
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const startIso = document.getElementById('date-start').value || '';
    const endIso = document.getElementById('date-end').value || '';
    const activeIso = thaiCalTarget === 'start' ? startIso : endIso;

    const cells = [];
    for (let i = 0; i < firstDow; i++) {
        cells.push('<span class="thai-cal-day is-empty"></span>');
    }
    for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${thaiCalYear}-${String(thaiCalMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const classes = ['thai-cal-day'];
        if (iso === todayIso) classes.push('is-today');
        if (startIso && endIso && iso > startIso && iso < endIso) classes.push('is-in-range');
        if (iso === activeIso || iso === startIso || iso === endIso) classes.push('is-selected');
        cells.push(`<button type="button" class="${classes.join(' ')}" data-iso="${iso}">${d}</button>`);
    }
    daysEl.innerHTML = cells.join('');

    daysEl.querySelectorAll('button[data-iso]').forEach(btn => {
        btn.addEventListener('click', () => {
            const picked = btn.dataset.iso;
            setThaiDateField(thaiCalTarget, picked);
            const s = document.getElementById('date-start').value;
            const e = document.getElementById('date-end').value;
            if (s && e && s > e) {
                setThaiDateField('start', e);
                setThaiDateField('end', s);
            }
            closeThaiCalendar();
        });
    });
}

function openThaiCalendar(which, anchorBtn) {
    const pop = document.getElementById('thai-cal-popover');
    if (!pop) return;

    if (thaiCalTarget === which && !pop.hidden) {
        closeThaiCalendar();
        return;
    }

    thaiCalTarget = which;
    document.getElementById('date-start-btn')?.classList.toggle('is-open', which === 'start');
    document.getElementById('date-end-btn')?.classList.toggle('is-open', which === 'end');

    const currentIso = document.getElementById(which === 'start' ? 'date-start' : 'date-end').value;
    if (currentIso) {
        const [y, m] = currentIso.split('-').map(Number);
        thaiCalYear = y;
        thaiCalMonth = m - 1;
    } else {
        const now = new Date();
        thaiCalYear = now.getFullYear();
        thaiCalMonth = now.getMonth();
    }

    renderThaiCalendar();
    pop.hidden = false;

    const rect = anchorBtn.getBoundingClientRect();
    const popWidth = 296;
    const left = Math.min(Math.max(10, rect.left), window.innerWidth - popWidth - 10);
    const top = Math.min(rect.bottom + 8, window.innerHeight - 340);
    pop.style.left = `${left}px`;
    pop.style.top = `${Math.max(10, top)}px`;
}

function initThaiDatePicker() {
    const monthSel = document.getElementById('thai-cal-month');
    const yearSel = document.getElementById('thai-cal-year');
    if (!monthSel || !yearSel) return;

    monthSel.innerHTML = THAI_MONTHS.map((m, idx) => `<option value="${idx}">${m}</option>`).join('');
    const curYear = new Date().getFullYear();
    const years = [];
    for (let y = curYear - 5; y <= curYear + 2; y++) {
        years.push(`<option value="${y}">พ.ศ. ${y + 543}</option>`);
    }
    yearSel.innerHTML = years.join('');

    document.getElementById('date-start-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openThaiCalendar('start', e.currentTarget);
    });
    document.getElementById('date-end-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openThaiCalendar('end', e.currentTarget);
    });

    document.getElementById('thai-cal-prev').addEventListener('click', () => {
        thaiCalMonth--;
        if (thaiCalMonth < 0) { thaiCalMonth = 11; thaiCalYear--; }
        renderThaiCalendar();
    });
    document.getElementById('thai-cal-next').addEventListener('click', () => {
        thaiCalMonth++;
        if (thaiCalMonth > 11) { thaiCalMonth = 0; thaiCalYear++; }
        renderThaiCalendar();
    });
    monthSel.addEventListener('change', (e) => {
        thaiCalMonth = Number(e.target.value);
        renderThaiCalendar();
    });
    yearSel.addEventListener('change', (e) => {
        thaiCalYear = Number(e.target.value);
        renderThaiCalendar();
    });

    document.getElementById('thai-cal-today').addEventListener('click', () => {
        const now = new Date();
        const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        setThaiDateField(thaiCalTarget, iso);
        closeThaiCalendar();
    });
    document.getElementById('thai-cal-clear').addEventListener('click', () => {
        setThaiDateField(thaiCalTarget, '');
        closeThaiCalendar();
    });

    document.addEventListener('click', (e) => {
        const pop = document.getElementById('thai-cal-popover');
        if (!pop || pop.hidden) return;
        if (!pop.contains(e.target) && !e.target.closest('.thai-date-btn')) {
            closeThaiCalendar();
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeThaiCalendar();
    });
}

document.addEventListener('DOMContentLoaded', () => {
    populateUnitDropdowns();
    initThaiDatePicker();

    // Layer 1 Login
    const loginForm = document.getElementById('login-form');
    const pwInput = document.getElementById('admin-password');
    const loginError = document.getElementById('login-error');

    document.getElementById('toggle-password').addEventListener('click', (e) => {
        const isPw = pwInput.type === 'password';
        pwInput.type = isPw ? 'text' : 'password';
        e.target.textContent = isPw ? 'ซ่อน' : 'แสดง';
    });

    loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (pwInput.value.trim() === ADMIN_PASSCODE) {
            loginError.hidden = true;
            sessionStorage.setItem(SESSION_AUTH_KEY, '1');
            unlockDashboard();
        } else {
            loginError.hidden = false;
            pwInput.select();
        }
    });

    // Top Actions
    document.getElementById('btn-logout').addEventListener('click', lockDashboard);
    document.getElementById('btn-refresh').addEventListener('click', () => fetchSheetData(false));
    document.getElementById('btn-export-pdf').addEventListener('click', exportDashboardPDF);

    // Date Filters
    document.querySelectorAll('#date-presets .pill').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#date-presets .pill').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentRange = btn.dataset.range;
            setThaiDateField('start', '');
            setThaiDateField('end', '');
            closeThaiCalendar();
            renderDashboard();
        });
    });

    document.getElementById('btn-apply-date').addEventListener('click', () => {
        customStartDate = document.getElementById('date-start').value || null;
        customEndDate = document.getElementById('date-end').value || null;
        if (!customStartDate && !customEndDate) return;
        document.querySelectorAll('#date-presets .pill').forEach(b => b.classList.remove('active'));
        currentRange = 'custom';
        renderDashboard();
    });

    document.getElementById('unit-filter-select').addEventListener('change', (e) => {
        selectedUnitFilter = e.target.value;
        renderDashboard();
    });

    // Layer 2: Sepsis Admin Login with 2-fail / 15-min lockout
    const sepsisPwInput = document.getElementById('sepsis-password');
    const sepsisErr = document.getElementById('sepsis-error');

    document.getElementById('toggle-sepsis-password').addEventListener('click', (e) => {
        const isPw = sepsisPwInput.type === 'password';
        sepsisPwInput.type = isPw ? 'text' : 'password';
        e.target.textContent = isPw ? 'ซ่อน' : 'แสดง';
    });

    document.getElementById('sepsis-login-form').addEventListener('submit', (e) => {
        e.preventDefault();
        if (updateSepsisLockoutUI()) return;

        if (sepsisPwInput.value.trim() === SEPSIS_PASSCODE) {
            saveSepsisLockState({ fails: 0, lockedUntil: 0 });
            sepsisErr.hidden = true;
            sessionStorage.setItem(SEPSIS_SESSION_KEY, '1');
            unlockSepsisPanel();
        } else {
            const lockState = getSepsisLockState();
            const newFails = lockState.fails + 1;
            if (newFails > SEPSIS_MAX_ALLOWED_FAILS) {
                saveSepsisLockState({ fails: newFails, lockedUntil: Date.now() + SEPSIS_LOCKOUT_MS });
                updateSepsisLockoutUI();
            } else {
                saveSepsisLockState({ fails: newFails, lockedUntil: 0 });
                const remain = SEPSIS_MAX_ALLOWED_FAILS - newFails;
                sepsisErr.textContent = remain === 0
                    ? `รหัสผ่านไม่ถูกต้อง (ผิดครั้งที่ ${newFails}/${SEPSIS_MAX_ALLOWED_FAILS} — หากผิดอีกครั้งจะถูกล็อค 15 นาที)`
                    : `รหัสผ่านไม่ถูกต้อง (ผิดครั้งที่ ${newFails}/${SEPSIS_MAX_ALLOWED_FAILS})`;
                sepsisErr.hidden = false;
                sepsisPwInput.select();
            }
        }
    });

    document.getElementById('btn-sepsis-lock').addEventListener('click', lockSepsisPanel);
    document.getElementById('sepsis-search-hn').addEventListener('input', (e) => {
        sepsisSearchQuery = e.target.value;
        sepsisPage = 1;
        renderSepsisTable();
    });
    document.getElementById('sepsis-filter-unit').addEventListener('change', (e) => {
        sepsisUnitFilter = e.target.value;
        sepsisPage = 1;
        renderSepsisTable();
    });
    document.getElementById('sepsis-filter-score').addEventListener('change', (e) => {
        sepsisScoreFilter = e.target.value;
        sepsisPage = 1;
        renderSepsisTable();
    });
    document.getElementById('btn-sepsis-prev').addEventListener('click', () => {
        if (sepsisPage > 1) { sepsisPage--; renderSepsisTable(); }
    });
    document.getElementById('btn-sepsis-next').addEventListener('click', () => {
        sepsisPage++;
        renderSepsisTable();
    });

    // Refresh if tab returns after >= 5 min
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && sessionStorage.getItem(SESSION_AUTH_KEY) === '1' && Date.now() - lastFetchedAt >= AUTO_REFRESH_MS) {
            fetchSheetData(true);
        }
    });

    if (sessionStorage.getItem(SESSION_AUTH_KEY) === '1') {
        unlockDashboard();
    }
});

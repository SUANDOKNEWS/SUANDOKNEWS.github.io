// SUANDOK NEWS - Admin Usage Dashboard Script
// Shows N (assessment counts) by Unit (14 units, distinct colors) & Room, with PDF Export

const ADMIN_PASSCODE = 'newsadmin';
const SESSION_AUTH_KEY = 'suandoknews_admin_authed';

const SHEET_ID = '1-WUvRxljBV36lhPt28qoI6riCdZgFL4kD0hxystmtDU';
const SHEET_GID = '11227822';

// 14 หน่วยตรวจตาม MPEWS พร้อมสีเฉพาะแต่ละหน่วย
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

// Map room -> unit info
const ROOM_TO_UNIT = new Map();
LOCATION_UNITS.forEach(group => {
    group.rooms.forEach(room => {
        ROOM_TO_UNIT.set(room, group);
    });
});

// State
let rawRecords = []; // { date: Date | null, rawLocation: string, unit: string, room: string }
let currentRange = 'all';
let customStartDate = null;
let customEndDate = null;
let selectedUnitFilter = 'ALL';
let hideZeroRooms = true;

let unitChartInstance = null;
let roomChartInstance = null;

// Register ChartDataLabels plugin
if (typeof Chart !== 'undefined' && typeof ChartDataLabels !== 'undefined') {
    Chart.register(ChartDataLabels);
}

// ============= NORMALIZE HISTORICAL + NEW LOCATION NAMES =============
function normalizeLocation(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw || raw === '-') {
        return { unit: 'อื่นๆ', room: 'อื่นๆ' };
    }

    // 1. Exact match with canonical MPEWS room names
    if (ROOM_TO_UNIT.has(raw)) {
        return { unit: ROOM_TO_UNIT.get(raw).unit, room: raw };
    }

    // 2. "อื่นๆ: ..." format
    if (raw.startsWith('อื่นๆ')) {
        return { unit: 'อื่นๆ', room: 'อื่นๆ' };
    }

    const lower = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    const compact = lower.replace(/\s+/g, '');

    // 3. Case-insensitive / whitespace-insensitive canonical match
    for (const [room, group] of ROOM_TO_UNIT.entries()) {
        if (room.toLowerCase() === lower || room.toLowerCase().replace(/\s+/g, '') === compact) {
            return { unit: group.unit, room };
        }
    }

    // 4. Historical free-text OPD number patterns (e.g., Opd29, opd27, Od29, Opf27, Ops27, OPD9, 27)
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

    // 5. Common historical aliases from existing Google Sheet
    if (compact.includes('triage') || compact.includes('triave') || lower.includes('คัดกรอง')) {
        return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'จุด Triage' };
    }
    if (compact === 'ems' || lower.startsWith('ems ')) {
        return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'EMS' };
    }
    if (compact === 'er' || lower === 'ห้องฉุกเฉิน') {
        return { unit: 'ฉุกเฉิน', room: 'ER' };
    }
    if (compact.includes('eid')) {
        return { unit: 'หน่วยที่ 7', room: 'EID complex' };
    }
    if (compact === 'pcu') {
        return { unit: 'หน่วยที่ 4', room: 'PCU' };
    }
    if (compact === 'csc') {
        return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'CSC' };
    }
    if (compact === 'ods') {
        return { unit: 'หน่วยที่ 2', room: 'ODS' };
    }
    if (compact === 'ekg') {
        return { unit: 'เคมีบำบัด', room: 'EKG' };
    }
    if (compact === 'ncds' || compact === 'ncd') {
        return { unit: 'หน่วยที่ 4', room: 'NCDs' };
    }
    if (compact.includes('telemed')) {
        return { unit: 'หน่วยที่ 1', room: 'Telemedicine' };
    }
    if (compact.includes('retina')) {
        return { unit: 'หน่วยที่ 3', room: 'Retina' };
    }
    if (compact.includes('ostomy')) {
        return { unit: 'หน่วยที่ 6', room: 'Ostomy' };
    }
    if (lower.includes('รังสี')) {
        return { unit: 'หน่วยที่ 6', room: 'รังสีรักษา' };
    }
    if (lower.includes('เคมีบำบัด') || compact.includes('chemo')) {
        return { unit: 'เคมีบำบัด', room: 'ห้องให้ยาเคมีบำบัด' };
    }
    if (lower.includes('สังเกตอาการ') || compact.includes('obs')) {
        return { unit: 'สังเกตอาการ', room: 'หอผู้ป่วยสังเกตอาการ' };
    }
    if (lower.includes('injection')) {
        return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'Injection Room' };
    }
    if (lower.includes('dressing')) {
        return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'Dressing Room' };
    }
    if (lower.includes('refer')) {
        return { unit: 'บริการแพทย์ฉุกเฉิน', room: 'Refer' };
    }

    return { unit: 'อื่นๆ', room: 'อื่นๆ' };
}

// ============= GOOGLE SHEET DATA FETCHING =============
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

function fetchViaJsonp() {
    return new Promise((resolve, reject) => {
        const cbName = '__newsGvizCb_' + Date.now();
        const script = document.createElement('script');
        const timeout = setTimeout(() => {
            cleanup();
            reject(new Error('หมดเวลาเชื่อมต่อ Google Sheet'));
        }, 15000);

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

        const tq = encodeURIComponent('SELECT A, B');
        script.src = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json;responseHandler:${cbName}&tq=${tq}&gid=${SHEET_GID}`;
        document.body.appendChild(script);
    });
}

async function fetchSheetData() {
    showStatus('กำลังดึงข้อมูลจาก Google Sheet...', false);
    const refreshBtn = document.getElementById('btn-refresh');
    if (refreshBtn) refreshBtn.disabled = true;

    try {
        let gviz;
        try {
            const tq = encodeURIComponent('SELECT A, B');
            const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&tq=${tq}&gid=${SHEET_GID}`;
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const text = await res.text();
            const jsonMatch = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]+)\);?\s*$/);
            if (!jsonMatch) throw new Error('Invalid gviz response');
            gviz = JSON.parse(jsonMatch[1]);
        } catch (fetchErr) {
            gviz = await fetchViaJsonp();
        }

        const rows = (gviz && gviz.table && gviz.table.rows) ? gviz.table.rows : [];
        rawRecords = [];

        rows.forEach(r => {
            const c0 = r.c && r.c[0];
            const c1 = r.c && r.c[1];
            const date = parseGvizDate(c0);
            const rawLoc = c1 ? (c1.v !== null && c1.v !== undefined ? String(c1.v) : '') : '';
            // Skip completely empty rows
            if (!date && !rawLoc.trim()) return;
            const norm = normalizeLocation(rawLoc);
            rawRecords.push({
                date,
                rawLocation: rawLoc.trim(),
                unit: norm.unit,
                room: norm.room
            });
        });

        hideStatus();
        const nowStr = new Date().toLocaleString('th-TH', {
            year: 'numeric', month: 'short', day: 'numeric',
            hour: '2-digit', minute: '2-digit'
        });
        document.getElementById('last-updated-text').textContent = `อัปเดตล่าสุด: ${nowStr} · ข้อมูลทั้งหมด ${rawRecords.length.toLocaleString('th-TH')} รายการ`;
        document.getElementById('report-generated-at').textContent = nowStr;

        renderDashboard();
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

// ============= FILTERING & AGGREGATION =============
function getFilteredRecords() {
    const now = new Date();
    let start = null;
    let end = null;

    if (currentRange === 'this_month') {
        start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (currentRange === 'last_30') {
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (currentRange === 'last_7') {
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (currentRange === 'custom') {
        start = customStartDate ? new Date(customStartDate + 'T00:00:00') : null;
        end = customEndDate ? new Date(customEndDate + 'T23:59:59.999') : null;
    }

    if (!start && !end) return rawRecords;

    return rawRecords.filter(rec => {
        if (!rec.date) return false;
        if (start && rec.date < start) return false;
        if (end && rec.date > end) return false;
        return true;
    });
}

function getPeriodLabelText(records) {
    if (currentRange === 'this_month') return 'ช่วงข้อมูล: เดือนนี้';
    if (currentRange === 'last_30') return 'ช่วงข้อมูล: 30 วันล่าสุด';
    if (currentRange === 'last_7') return 'ช่วงข้อมูล: 7 วันล่าสุด';
    if (currentRange === 'custom') {
        const s = customStartDate || 'เริ่มต้น';
        const e = customEndDate || 'ปัจจุบัน';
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
    const records = getFilteredRecords();
    const { unitCounts, roomCounts } = aggregateCounts(records);
    const totalN = records.length;

    // Period label
    document.getElementById('report-period-label').textContent = getPeriodLabelText(records);

    // KPIs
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
    document.getElementById('unit-chart-pill').textContent = `รวม N = ${totalN.toLocaleString('th-TH')}`;

    renderLegend(unitCounts);
    renderUnitChart(unitCounts);
    renderRoomChart(roomCounts);
    renderSummaryTable(unitCounts, roomCounts, totalN);
}

function renderLegend(unitCounts) {
    const container = document.getElementById('unit-legend');
    container.innerHTML = LOCATION_UNITS.map(group => {
        const n = unitCounts.get(group.unit) || 0;
        return `
            <span class="legend-item">
                <span class="legend-dot" style="background:${group.color};"></span>
                <span>${group.unit}</span>
                <span class="legend-n">${n.toLocaleString('th-TH')}</span>
            </span>
        `;
    }).join('');
}

function renderUnitChart(unitCounts) {
    const sortedUnits = [...LOCATION_UNITS]
        .map(g => ({ unit: g.unit, color: g.color, n: unitCounts.get(g.unit) || 0 }))
        .sort((a, b) => b.n - a.n);

    const wrap = document.getElementById('unit-chart-wrap');
    wrap.style.height = Math.max(380, sortedUnits.length * 34 + 60) + 'px';

    const ctx = document.getElementById('unitChart').getContext('2d');
    if (unitChartInstance) unitChartInstance.destroy();

    const maxVal = Math.max(10, ...sortedUnits.map(d => d.n));

    unitChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: sortedUnits.map(d => d.unit),
            datasets: [{
                label: 'จำนวนการประเมิน (N)',
                data: sortedUnits.map(d => d.n),
                backgroundColor: sortedUnits.map(d => d.color),
                borderRadius: 7,
                barThickness: 22
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 350 },
            layout: { padding: { right: 56, left: 6, top: 6, bottom: 6 } },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => ` N = ${ctx.raw.toLocaleString('th-TH')} ครั้ง`
                    }
                },
                datalabels: {
                    anchor: 'end',
                    align: 'right',
                    offset: 6,
                    color: '#0f172a',
                    font: { family: 'Sarabun', weight: 'bold', size: 13 },
                    formatter: (val) => val.toLocaleString('th-TH')
                }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    suggestedMax: Math.ceil(maxVal * 1.14),
                    grid: { color: '#f1f5f9' },
                    ticks: {
                        font: { family: 'Sarabun', size: 12 },
                        callback: (val) => Number(val).toLocaleString('th-TH')
                    }
                },
                y: {
                    grid: { display: false },
                    ticks: {
                        color: '#1e293b',
                        font: { family: 'Sarabun', size: 13, weight: '700' }
                    }
                }
            }
        }
    });
}

function renderRoomChart(roomCounts) {
    let roomItems = [];
    LOCATION_UNITS.forEach(group => {
        if (selectedUnitFilter !== 'ALL' && group.unit !== selectedUnitFilter) return;
        group.rooms.forEach(room => {
            const n = roomCounts.get(room) || 0;
            if (hideZeroRooms && n === 0) return;
            roomItems.push({
                room,
                unit: group.unit,
                color: group.color,
                n
            });
        });
    });

    // Sort by N descending, then unit order
    roomItems.sort((a, b) => b.n - a.n);

    // If everything hidden because N=0, show all rooms of selected unit(s)
    if (roomItems.length === 0) {
        LOCATION_UNITS.forEach(group => {
            if (selectedUnitFilter !== 'ALL' && group.unit !== selectedUnitFilter) return;
            group.rooms.forEach(room => {
                roomItems.push({ room, unit: group.unit, color: group.color, n: 0 });
            });
        });
    }

    const wrap = document.getElementById('room-chart-wrap');
    wrap.style.height = Math.max(300, roomItems.length * 32 + 64) + 'px';

    const ctx = document.getElementById('roomChart').getContext('2d');
    if (roomChartInstance) roomChartInstance.destroy();

    const maxVal = Math.max(10, ...roomItems.map(d => d.n));

    roomChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: roomItems.map(d => `${d.room} (${d.unit})`),
            datasets: [{
                label: 'จำนวนการประเมิน (N)',
                data: roomItems.map(d => d.n),
                backgroundColor: roomItems.map(d => d.color),
                borderRadius: 6,
                barThickness: 20
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 350 },
            layout: { padding: { right: 56, left: 6, top: 6, bottom: 6 } },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => ` N = ${ctx.raw.toLocaleString('th-TH')} ครั้ง`
                    }
                },
                datalabels: {
                    anchor: 'end',
                    align: 'right',
                    offset: 6,
                    color: '#0f172a',
                    font: { family: 'Sarabun', weight: 'bold', size: 13 },
                    formatter: (val) => val.toLocaleString('th-TH')
                }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    suggestedMax: Math.ceil(maxVal * 1.14),
                    grid: { color: '#f1f5f9' },
                    ticks: {
                        font: { family: 'Sarabun', size: 12 },
                        callback: (val) => Number(val).toLocaleString('th-TH')
                    }
                },
                y: {
                    grid: { display: false },
                    ticks: {
                        color: '#1e293b',
                        font: { family: 'Sarabun', size: 12, weight: '600' }
                    }
                }
            }
        }
    });
}

function renderSummaryTable(unitCounts, roomCounts, totalN) {
    const tbody = document.getElementById('summary-table-body');
    const rowsHtml = [];

    LOCATION_UNITS.forEach(group => {
        const unitN = unitCounts.get(group.unit) || 0;
        const roomsToShow = group.rooms.filter(r => !hideZeroRooms || (roomCounts.get(r) || 0) > 0);
        if (hideZeroRooms && unitN === 0) return;

        const pctUnit = totalN > 0 ? ((unitN / totalN) * 100).toFixed(1) : '0.0';
        rowsHtml.push(`
            <tr class="unit-subtotal-row">
                <td>
                    <span class="unit-tag-cell">
                        <span class="legend-dot" style="background:${group.color};"></span>
                        <span>${group.unit}</span>
                    </span>
                </td>
                <td>รวมทุกห้องใน${group.unit}</td>
                <td style="text-align:right;">
                    <span class="n-pill" style="background:${group.color};">${unitN.toLocaleString('th-TH')}</span>
                </td>
                <td style="text-align:right;"><strong>${pctUnit}%</strong></td>
            </tr>
        `);

        const sortedRooms = [...roomsToShow].sort((a, b) => (roomCounts.get(b) || 0) - (roomCounts.get(a) || 0));
        sortedRooms.forEach(room => {
            const rN = roomCounts.get(room) || 0;
            const pctRoom = totalN > 0 ? ((rN / totalN) * 100).toFixed(1) : '0.0';
            rowsHtml.push(`
                <tr>
                    <td style="padding-left:32px; color:#64748b;">↳ ${group.unit}</td>
                    <td>${room}</td>
                    <td style="text-align:right; font-weight:700;">${rN.toLocaleString('th-TH')}</td>
                    <td style="text-align:right; color:#64748b;">${pctRoom}%</td>
                </tr>
            `);
        });
    });

    if (rowsHtml.length === 0) {
        rowsHtml.push('<tr><td colspan="4" style="text-align:center; padding:28px; color:#64748b;">ไม่พบข้อมูลในช่วงเวลาที่เลือก</td></tr>');
    }

    tbody.innerHTML = rowsHtml.join('');
    document.getElementById('table-total-n').textContent = totalN.toLocaleString('th-TH');
}

// ============= PDF EXPORT =============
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
        const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const margin = 10;
        const usableWidth = pageWidth - margin * 2;
        const usableHeight = pageHeight - margin * 2;

        // Capture each section cleanly to avoid awkward mid-card page splits
        const reportRoot = document.getElementById('report-content');
        const sections = Array.from(reportRoot.children);

        // Temporarily hide .no-print inside reportRoot
        const noPrintEls = reportRoot.querySelectorAll('.no-print');
        noPrintEls.forEach(el => el.dataset.prevDisplay = el.style.display);
        noPrintEls.forEach(el => el.style.display = 'none');

        let cursorY = margin;

        for (let i = 0; i < sections.length; i++) {
            const sec = sections[i];
            const canvas = await html2canvas(sec, {
                scale: 2,
                useCORS: true,
                backgroundColor: '#ffffff',
                logging: false
            });

            const imgWidth = usableWidth;
            const imgHeight = (canvas.height * imgWidth) / canvas.width;

            // If section fits on one page but doesn't fit in remaining space, add page
            if (imgHeight <= usableHeight && cursorY + imgHeight > pageHeight - margin) {
                pdf.addPage();
                cursorY = margin;
            }

            if (imgHeight <= usableHeight) {
                const imgData = canvas.toDataURL('image/jpeg', 0.92);
                pdf.addImage(imgData, 'JPEG', margin, cursorY, imgWidth, imgHeight, undefined, 'FAST');
                cursorY += imgHeight + 4;
            } else {
                // Tall section (e.g. full room chart or long table): slice across pages cleanly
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
                    pdf.addImage(sliceCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', margin, cursorY, imgWidth, sliceMm, undefined, 'FAST');

                    offsetY += currentSlicePx;
                    if (offsetY < canvas.height) {
                        pdf.addPage();
                        cursorY = margin;
                    } else {
                        cursorY += sliceMm + 4;
                    }
                }
            }
        }

        // Restore .no-print elements
        noPrintEls.forEach(el => {
            el.style.display = el.dataset.prevDisplay || '';
            delete el.dataset.prevDisplay;
        });

        const stamp = new Date().toISOString().slice(0, 10);
        pdf.save(`SUANDOK_NEWS_Usage_Dashboard_${stamp}.pdf`);
    } catch (err) {
        console.error('PDF export error:', err);
        alert('ไม่สามารถสร้างไฟล์ PDF อัตโนมัติได้ ระบบจะเปิดหน้าต่างพิมพ์เป็น PDF แทน');
        window.print();
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalHtml;
    }
}

// ============= AUTH & INIT =============
function populateUnitFilterDropdown() {
    const sel = document.getElementById('unit-filter-select');
    LOCATION_UNITS.forEach(group => {
        const opt = document.createElement('option');
        opt.value = group.unit;
        opt.textContent = group.unit;
        sel.appendChild(opt);
    });
}

function unlockDashboard() {
    document.getElementById('login-gate').hidden = true;
    document.getElementById('dashboard-app').hidden = false;
    fetchSheetData();
}

function lockDashboard() {
    sessionStorage.removeItem(SESSION_AUTH_KEY);
    document.getElementById('dashboard-app').hidden = true;
    document.getElementById('login-gate').hidden = false;
    const pw = document.getElementById('admin-password');
    if (pw) {
        pw.value = '';
        pw.focus();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    populateUnitFilterDropdown();

    // Login form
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

    // Actions
    document.getElementById('btn-logout').addEventListener('click', lockDashboard);
    document.getElementById('btn-refresh').addEventListener('click', fetchSheetData);
    document.getElementById('btn-export-pdf').addEventListener('click', exportDashboardPDF);

    // Date presets
    document.querySelectorAll('#date-presets .pill').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#date-presets .pill').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentRange = btn.dataset.range;
            document.getElementById('date-start').value = '';
            document.getElementById('date-end').value = '';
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

    document.getElementById('toggle-hide-zero').addEventListener('change', (e) => {
        hideZeroRooms = e.target.checked;
        renderDashboard();
    });

    document.getElementById('unit-filter-select').addEventListener('change', (e) => {
        selectedUnitFilter = e.target.value;
        renderDashboard();
    });

    // Check existing session
    if (sessionStorage.getItem(SESSION_AUTH_KEY) === '1') {
        unlockDashboard();
    }
});

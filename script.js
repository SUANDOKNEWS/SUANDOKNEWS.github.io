// SUANDOK NEWS - National Early Warning Score Script
// Modern, Enhanced Version (v6.0 - MPEWS Location Picker & Persistent Room Flow)

// ตัวแปรเก็บคะแนนของแต่ละหมวด
let scores = {
    respiratory: 0,
    oxygen: 0,
    supp_oxygen: 0,
    temperature: 0,
    bp: 0,
    heart_rate: 0,
    avpu: 0
};

// ตัวแปรเก็บว่าเลือก scale ไหนอยู่
let selectedOxygenScale = null;

// สถานะการบันทึกและสถานที่ประเมินล่าสุด (คงค่าไว้ใน localStorage)
let isSavingRecord = false;
let selectedLocation = '';
let selectedLocationOther = '';
const ROOM_PREFERENCES_KEY = 'newsRoomPreferences';

// รายการหน่วยตรวจและห้องตรวจตาม MPEWS (14 หน่วยตรวจ)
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

function findUnitByRoom(roomName) {
    if (!roomName) return null;
    return LOCATION_UNITS.find(group => group.rooms.includes(roomName)) || null;
}

function updateLocationTrigger() {
    const btn = document.getElementById('location-picker-trigger');
    const unitEl = document.getElementById('location-trigger-unit');
    const textEl = document.getElementById('location-trigger-text');
    const actionEl = document.getElementById('location-trigger-action');
    if (!btn || !unitEl || !textEl || !actionEl) return;

    if (selectedLocation) {
        const group = findUnitByRoom(selectedLocation);
        btn.classList.add('has-value');
        textEl.textContent = selectedLocation;
        textEl.classList.remove('is-placeholder');
        actionEl.textContent = 'เปลี่ยน';
        if (group) {
            unitEl.textContent = group.unit;
            unitEl.hidden = false;
        } else {
            unitEl.hidden = true;
        }
    } else {
        btn.classList.remove('has-value');
        textEl.textContent = 'แตะเพื่อเลือกห้องตรวจ / หน่วยตรวจ';
        textEl.classList.add('is-placeholder');
        actionEl.textContent = 'เลือก';
        unitEl.hidden = true;
    }
}

function saveRoomPreferences() {
    try {
        localStorage.setItem(ROOM_PREFERENCES_KEY, JSON.stringify({
            location: selectedLocation,
            locationOther: selectedLocationOther
        }));
    } catch (error) {
        console.warn('Unable to save room preferences:', error);
    }
}

function restoreRoomPreferences() {
    try {
        const saved = JSON.parse(localStorage.getItem(ROOM_PREFERENCES_KEY) || '{}');
        selectedLocation = saved.location || '';
        selectedLocationOther = saved.locationOther || '';
    } catch (error) {
        console.warn('Unable to restore room preferences:', error);
    }

    const selectEl = document.getElementById('location-select');
    const otherEl = document.getElementById('locationOtherInput');
    if (selectEl) selectEl.value = selectedLocation;
    if (otherEl) {
        otherEl.value = selectedLocationOther;
        otherEl.style.display = selectedLocation === 'อื่นๆ' ? 'block' : 'none';
    }
    updateLocationTrigger();
}

function applyLocationSelection(value) {
    const selectEl = document.getElementById('location-select');
    const otherEl = document.getElementById('locationOtherInput');

    selectedLocation = value;
    if (value !== 'อื่นๆ') {
        selectedLocationOther = '';
        if (otherEl) otherEl.value = '';
    }

    if (selectEl) selectEl.value = value;
    if (otherEl) {
        otherEl.style.display = value === 'อื่นๆ' ? 'block' : 'none';
        if (value === 'อื่นๆ') setTimeout(() => otherEl.focus(), 60);
    }

    updateLocationTrigger();
    saveRoomPreferences();
}

function getEffectiveLocationValue() {
    if (!selectedLocation) return '-';
    if (selectedLocation === 'อื่นๆ') {
        const customText = (selectedLocationOther || '').trim();
        return customText ? `อื่นๆ: ${customText}` : 'อื่นๆ';
    }
    return selectedLocation;
}

function renderLocationPicker(query = '') {
    const list = document.getElementById('location-picker-list');
    if (!list) return;
    const normalized = query.trim().toLowerCase();

    const filteredGroups = LOCATION_UNITS.map(group => {
        const unitMatch = group.unit.toLowerCase().includes(normalized);
        const rooms = normalized && !unitMatch
            ? group.rooms.filter(room => room.toLowerCase().includes(normalized))
            : group.rooms;
        return { ...group, rooms };
    }).filter(group => group.rooms.length > 0);

    if (filteredGroups.length === 0) {
        list.innerHTML = '<div class="picker-empty">ไม่พบห้องตรวจที่ค้นหา</div>';
        return;
    }

    list.innerHTML = filteredGroups.map(group => `
        <div class="picker-unit-group">
            <div class="picker-unit-header">
                <span class="picker-unit-dot" style="background: ${group.color};"></span>
                <span class="picker-unit-title">${group.unit}</span>
            </div>
            <div class="picker-room-grid">
                ${group.rooms.map(room => {
                    const isSelected = room === selectedLocation;
                    return `<button type="button" class="picker-room-btn${isSelected ? ' is-selected' : ''}" data-room="${room.replace(/"/g, '&quot;')}">${isSelected ? '<span class="picker-check">✓</span>' : ''}${room}</button>`;
                }).join('')}
            </div>
        </div>
    `).join('');

    list.querySelectorAll('.picker-room-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            applyLocationSelection(btn.dataset.room);
            closeLocationPicker();
        });
    });
}

function openLocationPicker() {
    const modal = document.getElementById('location-picker-modal');
    const searchInput = document.getElementById('location-search-input');
    if (!modal) return;

    if (searchInput) searchInput.value = '';
    renderLocationPicker('');
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
}

function closeLocationPicker() {
    const modal = document.getElementById('location-picker-modal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
}

// ฟังก์ชันเลือกตัวเลือกและกำหนดคะแนน (พร้อม Toggle Selection)
function selectOption(category, value, button) {
    const isSelected = button.classList.contains("selected");
    const buttons = document.getElementById(category).getElementsByTagName("button");
    
    for (let btn of buttons) {
        btn.classList.remove("selected");
    }

    if (isSelected) {
        scores[category] = 0;
    } else {
        scores[category] = value;
        button.classList.add("selected");
        
        button.style.transform = 'scale(1.05)';
        setTimeout(() => {
            button.style.transform = '';
        }, 150);
    }

    updateScore();
}

// ฟังก์ชันเฉพาะสำหรับเลือกค่าออกซิเจน (พร้อม Toggle Selection)
function selectOxygenOption(scale, value, button) {
    const isSelected = button.classList.contains("selected");
    const scale1Buttons = document.getElementById('oxygen_scale1').getElementsByTagName("button");
    const scale2Buttons = document.getElementById('oxygen_scale2').getElementsByTagName("button");
    
    for (let btn of scale1Buttons) {
        btn.classList.remove("selected");
    }
    for (let btn of scale2Buttons) {
        btn.classList.remove("selected");
    }

    if (isSelected) {
        scores.oxygen = 0;
        selectedOxygenScale = null;
    } else {
        scores.oxygen = value;
        button.classList.add("selected");
        selectedOxygenScale = scale;

        button.style.transform = 'scale(1.05)';
        setTimeout(() => {
            button.style.transform = '';
        }, 150);
    }

    updateScore();
}

// ฟังก์ชันตรวจสอบว่ามีคะแนน 3 ในหมวดใดบ้าง
function checkRedScores() {
    let redCategories = [];
    for (let category in scores) {
        if (scores[category] === 3) {
            redCategories.push(category);
        }
    }
    return redCategories;
}

// ฟังก์ชันแปลง category เป็นข้อความภาษาไทย
function getCategoryName(category) {
    const categoryNames = {
        'respiratory': 'อัตราการหายใจ',
        'oxygen': 'ความอิ่มตัวของออกซิเจน',
        'supp_oxygen': 'การใช้ออกซิเจนเสริม',
        'temperature': 'อุณหภูมิ',
        'bp': 'ความดันโลหิต',
        'heart_rate': 'อัตราการเต้นของหัวใจ',
        'avpu': 'ระดับความรู้สึกตัว'
    };
    return categoryNames[category] || category;
}

// --- START: GOOGLE FORM INTEGRATION (FIXED IDs) ---

const GOOGLE_FORM_URL = "https://docs.google.com/forms/d/e/1FAIpQLSdyP7JCRiBGqfdhUTVAcWXwZYjw5g_YkmAay1WgRL-WNRuOTA/formResponse";

// แก้ไขรหัส Entry ID ให้ถูกต้องตาม Source Code ของ Google Form
const GOOGLE_FORM_ENTRY_MAP = {
    location: "entry.1979543809", // รหัสที่ถูกต้องสำหรับ "สถานที่ที่ประเมิน"
    hn: "entry.2024629124",       // รหัสที่ถูกต้องสำหรับ "Hospital Number"
    score: "entry.1011439454",    // รหัสที่ถูกต้องสำหรับ "คะแนนรวม NEWs"
    time: "entry.794074384"       // รหัสที่ถูกต้องสำหรับ "เวลาที่ประเมิน"
};

/**
 * ฟังก์ชันส่งข้อมูลโดยใช้ Hidden Iframe
 */
function sendToGoogleForm(stats) {
    return new Promise((resolve, reject) => {
        try {
            // 1. สร้าง Iframe ที่ซ่อนอยู่
            const iframeName = 'gform_iframe_' + Date.now();
            const iframe = document.createElement('iframe');
            iframe.name = iframeName;
            iframe.style.display = 'none';
            document.body.appendChild(iframe);

            // 2. สร้าง Form
            const form = document.createElement('form');
            form.action = GOOGLE_FORM_URL;
            form.method = 'POST';
            form.target = iframeName;
            form.style.display = 'none';

            // 3. เตรียมข้อมูลที่จะส่ง
            const dataToSend = {
                [GOOGLE_FORM_ENTRY_MAP.location]: stats.location,
                [GOOGLE_FORM_ENTRY_MAP.hn]: stats.hn,
                [GOOGLE_FORM_ENTRY_MAP.score]: stats.score,
                [GOOGLE_FORM_ENTRY_MAP.time]: stats.time
            };

            // 4. สร้าง Input fields
            for (const key in dataToSend) {
                const input = document.createElement('input');
                input.type = 'hidden';
                input.name = key;
                input.value = dataToSend[key];
                form.appendChild(input);
            }

            document.body.appendChild(form);

            // 5. จัดการเมื่อส่งเสร็จ
            let loaded = false;
            iframe.onload = function() {
                if (loaded) {
                    document.body.removeChild(form);
                    document.body.removeChild(iframe);
                    resolve(true);
                }
                loaded = true;
            };

            // 6. ส่งฟอร์ม
            form.submit();
            console.log("Data submitted via hidden form:", stats);
            
            // Fallback: Resolve อัตโนมัติใน 1.5 วินาที
            setTimeout(() => {
                if(document.body.contains(form)) {
                    document.body.removeChild(form);
                    document.body.removeChild(iframe);
                    resolve(true);
                }
            }, 1500);

        } catch (error) {
            console.error("Error submitting form:", error);
            reject(error);
        }
    });
}

// --- END: GOOGLE FORM INTEGRATION ---

// ฟังก์ชันบันทึกสถิติ
function saveStatistics() {
    if (isSavingRecord) return;

    const locationValue = getEffectiveLocationValue();
    const hnInput = document.getElementById("hnInput");
    const hnValue = (hnInput ? hnInput.value.trim() : "") || "-";
    const totalScore = Object.values(scores).reduce((a, b) => a + b, 0);
    const currentDate = new Date();
    const timeString = currentDate.toLocaleString('th-TH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });

    const stats = {
        location: locationValue,
        hn: hnValue,
        score: totalScore.toString(),
        time: timeString,
        id: Date.now()
    };

    isSavingRecord = true;
    const submitBtn = document.getElementById('submitButton');
    const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'กำลังบันทึก...';
    }

    const finishAfterSave = (toastMessage) => {
        let allStats = JSON.parse(localStorage.getItem("newsStatistics")) || [];
        allStats.push(stats);
        localStorage.setItem("newsStatistics", JSON.stringify(allStats));

        updateStatisticsTable();
        showToast(toastMessage);

        isSavingRecord = false;
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnHtml;
        }

        // รีเซ็ตคะแนนและ HN เพื่อประเมินเคสถัดไปทันที โดยคงสถานที่ที่เลือกล่าสุดไว้ แล้วเลื่อนกลับด้านบนอัตโนมัติ
        resetScores(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    // เรียกใช้ฟังก์ชันส่งข้อมูลไปยัง Google Form (Google Sheet เดิม)
    sendToGoogleForm(stats).then(() => {
        finishAfterSave("บันทึกคะแนนเรียบร้อยแล้ว");
    }).catch(err => {
        console.error("Online submission failed, saving locally only", err);
        finishAfterSave("บันทึกในเครื่องเรียบร้อย (ออฟไลน์)");
    });
}

// Toast notification
function showToast(message) {
    const existingToast = document.querySelector('.toast');
    if (existingToast) {
        existingToast.remove();
    }

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
            <polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        ${message}
    `;
    toast.style.cssText = `
        position: fixed;
        bottom: 30px;
        left: 50%;
        transform: translateX(-50%) translateY(100px);
        background: linear-gradient(135deg, #10b981 0%, #059669 100%);
        color: white;
        padding: 14px 24px;
        border-radius: 12px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 10px;
        box-shadow: 0 10px 40px rgba(16, 185, 129, 0.4);
        z-index: 1000;
        transition: transform 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    `;
    toast.querySelector('svg').style.cssText = 'width: 20px; height: 20px;';
    
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.style.transform = 'translateX(-50%) translateY(0)';
    }, 10);

    setTimeout(() => {
        toast.style.transform = 'translateX(-50%) translateY(100px)';
        setTimeout(() => toast.remove(), 400);
    }, 3000);
}

// ฟังก์ชันลบรายการสถิติ
function deleteStatistic(id) {
    if (confirm("คุณต้องการลบรายการนี้หรือไม่?")) {
        let allStats = JSON.parse(localStorage.getItem("newsStatistics")) || [];
        allStats = allStats.filter(stat => stat.id !== id);
        localStorage.setItem("newsStatistics", JSON.stringify(allStats));
        updateStatisticsTable();
    }
}

// ฟังก์ชันแสดงตารางสถิติ
function updateStatisticsTable() {
    const tableBody = document.getElementById("statisticsBody");
    const allStats = JSON.parse(localStorage.getItem("newsStatistics")) || [];

    tableBody.innerHTML = "";

    if (allStats.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.innerHTML = `
            <div style="padding: 40px 20px; text-align: center; color: #9ca3af;">
                <svg style="width: 48px; height: 48px; margin: 0 auto 12px; opacity: 0.5;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M12 20V10"/>
                    <path d="M18 20V4"/>
                    <path d="M6 20v-4"/>
                </svg>
                <div>ยังไม่มีประวัติการบันทึก</div>
            </div>
        `;
        row.appendChild(cell);
        tableBody.appendChild(row);
        return;
    }

    allStats.sort((a, b) => b.id - a.id);

    allStats.forEach(stat => {
        const row = document.createElement("tr");

        const locationCell = document.createElement("td");
        locationCell.textContent = stat.location || "-";
        locationCell.style.fontWeight = "500";

        const hnCell = document.createElement("td");
        hnCell.textContent = stat.hn || "-";

        const scoreCell = document.createElement("td");
        const scoreBadge = document.createElement("span");
        scoreBadge.className = "score-badge";
        scoreBadge.textContent = stat.score;
        
        if (stat.score >= 7) {
            scoreBadge.classList.add("red");
        } else if (stat.score >= 5) {
            scoreBadge.classList.add("orange");
        } else if (stat.score >= 3) {
            scoreBadge.classList.add("yellow");
        } else {
            scoreBadge.classList.add("green");
        }
        scoreCell.appendChild(scoreBadge);

        const timeCell = document.createElement("td");
        timeCell.textContent = stat.time || "-";
        timeCell.style.fontSize = "0.85rem";
        timeCell.style.color = "#6b7280";

        const deleteCell = document.createElement("td");
        const deleteButton = document.createElement("button");
        deleteButton.innerHTML = "&#10005;";
        deleteButton.className = "delete-btn";
        deleteButton.onclick = function() {
            deleteStatistic(stat.id);
        };
        deleteCell.appendChild(deleteButton);

        row.appendChild(locationCell);
        row.appendChild(hnCell);
        row.appendChild(scoreCell);
        row.appendChild(timeCell);
        row.appendChild(deleteCell);

        tableBody.appendChild(row);
    });
}

// ฟังก์ชันคำนวณคะแนนรวม
function updateScore() {
    const totalScore = Object.values(scores).reduce((a, b) => a + b, 0);
    const totalScoreElement = document.getElementById("totalScore");
    const scoreCard = document.getElementById("scoreCard");
    const scoreIndicator = document.getElementById("scoreIndicator");
    
    totalScoreElement.style.transform = 'scale(1.1)';
    setTimeout(() => {
        totalScoreElement.style.transform = 'scale(1)';
    }, 150);
    
    totalScoreElement.innerText = totalScore;
    
    scoreCard.className = 'total-score-card';
    
    if (totalScore <= 2) {
        scoreCard.classList.add('level-green');
        scoreIndicator.textContent = 'ไม่เร่งด่วน';
        scoreIndicator.style.background = '#d1fae5';
        scoreIndicator.style.color = '#059669';
    } else if (totalScore <= 4) {
        scoreCard.classList.add('level-yellow');
        scoreIndicator.textContent = 'เร่งด่วนน้อย';
        scoreIndicator.style.background = '#fef3c7';
        scoreIndicator.style.color = '#d97706';
    } else if (totalScore <= 6) {
        scoreCard.classList.add('level-orange');
        scoreIndicator.textContent = 'เร่งด่วน';
        scoreIndicator.style.background = '#ffedd5';
        scoreIndicator.style.color = '#ea580c';
    } else {
        scoreCard.classList.add('level-red');
        scoreIndicator.textContent = 'ฉุกเฉิน';
        scoreIndicator.style.background = '#fee2e2';
        scoreIndicator.style.color = '#dc2626';
    }
    
    const redCategories = checkRedScores();
    updateAdvice(totalScore, redCategories);
}

function updateAdvice(score, redCategories) {
    let advice = "";
    let hasRedScore = redCategories.length > 0;
    
    let redScoreText = "";
    if (hasRedScore) {
        redScoreText = `<div class='red-score-alert'>
            <strong>พบ RED Score ในหมวด:</strong> ${redCategories.map(cat => getCategoryName(cat)).join(", ")}
            <br>แจ้งพยาบาลทันทีเพื่อพิจารณาส่งต่อห้องฉุกเฉิน ER
            <br>ต้องติดตามอาการอย่างใกล้ชิด
        </div>`;
    }
    
    const adviceElement = document.getElementById("advice");
    
    if (score >= 0 && score <= 2) {
        advice = "<strong>Non Urgent</strong> ไม่เร่งด่วน — ให้การดูแลตรวจสอบอาการทั่วไป แนะนำขั้นตอนการรับบริการ";
        adviceElement.style.background = hasRedScore ? '#fee2e2' : '#d1fae5';
        adviceElement.style.color = hasRedScore ? '#dc2626' : '#059669';
        adviceElement.style.borderLeft = hasRedScore ? '4px solid #ef4444' : '4px solid #10b981';
    } else if (score >= 3 && score <= 4) {
        advice = "<strong>Less Urgent</strong> เร่งด่วนน้อย — รายงานพยาบาลเพื่อประเมินซ้ำ พิจารณาให้พบแพทย์ภายใน 30 นาที";
        adviceElement.style.background = '#fef3c7';
        adviceElement.style.color = '#d97706';
        adviceElement.style.borderLeft = '4px solid #f59e0b';
    } else if (score >= 5 && score <= 6) {
        advice = "<strong>Urgent</strong> เร่งด่วน — แจ้งพยาบาลเพื่อประเมินอาการซ้ำและส่งต่อห้องฉุกเฉิน ER";
        adviceElement.style.background = '#ffedd5';
        adviceElement.style.color = '#ea580c';
        adviceElement.style.borderLeft = '4px solid #f97316';
    } else if (score >= 7) {
        advice = "<strong>Emergent</strong> ฉุกเฉิน — แจ้งพยาบาลและแพทย์เพื่อส่งต่อผู้ป่วยให้ได้รับการดูแลขั้นวิกฤต";
        adviceElement.style.background = '#fee2e2';
        adviceElement.style.color = '#dc2626';
        adviceElement.style.borderLeft = '4px solid #ef4444';
    }
    
    adviceElement.innerHTML = advice + (hasRedScore ? redScoreText : "");
}

function resetScores(shouldScroll = false) {
    scores = {
        respiratory: 0,
        oxygen: 0,
        supp_oxygen: 0,
        temperature: 0,
        bp: 0,
        heart_rate: 0,
        avpu: 0
    };
    
    selectedOxygenScale = null;
    
    const allButtons = document.querySelectorAll('.options button');
    allButtons.forEach(button => {
        button.classList.remove('selected');
    });
    
    // คงสถานที่ที่เลือกล่าสุดไว้เหมือน MPEWS ไม่ต้องกดเลือกซ้ำหลายรอบ
    const selectEl = document.getElementById('location-select');
    const otherEl = document.getElementById('locationOtherInput');
    if (selectEl) selectEl.value = selectedLocation;
    if (otherEl) {
        otherEl.value = selectedLocationOther;
        otherEl.style.display = selectedLocation === 'อื่นๆ' ? 'block' : 'none';
    }
    updateLocationTrigger();

    const hnEl = document.getElementById('hnInput');
    if (hnEl) hnEl.value = '';
    
    updateScore();
    
    const adviceElement = document.getElementById('advice');
    adviceElement.innerHTML = '';
    adviceElement.style.background = '#f9fafb';
    adviceElement.style.borderLeft = 'none';

    if (shouldScroll) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

document.addEventListener('DOMContentLoaded', function() {
    console.log('SUANDOK NEWS v6.0 loaded (MPEWS Location Picker & Persistent Room Flow)');
    restoreRoomPreferences();
    resetScores(false);
    updateStatisticsTable();

    const pickerTrigger = document.getElementById('location-picker-trigger');
    const pickerClose = document.getElementById('location-picker-close');
    const pickerModal = document.getElementById('location-picker-modal');
    const searchInput = document.getElementById('location-search-input');
    const selectEl = document.getElementById('location-select');
    const otherEl = document.getElementById('locationOtherInput');

    if (pickerTrigger) pickerTrigger.addEventListener('click', openLocationPicker);
    if (pickerClose) pickerClose.addEventListener('click', closeLocationPicker);
    if (pickerModal) {
        pickerModal.addEventListener('click', (e) => {
            if (e.target.id === 'location-picker-modal') closeLocationPicker();
        });
    }
    if (searchInput) {
        searchInput.addEventListener('input', (e) => renderLocationPicker(e.target.value));
    }
    if (selectEl) {
        selectEl.addEventListener('change', (e) => applyLocationSelection(e.target.value));
    }
    if (otherEl) {
        otherEl.addEventListener('input', (e) => {
            selectedLocationOther = e.target.value;
            saveRoomPreferences();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && pickerModal && pickerModal.style.display === 'flex') {
            closeLocationPicker();
        }
    });
    
    const inputs = document.querySelectorAll('.info-card input[type="text"]');
    inputs.forEach(input => {
        input.addEventListener('focus', function() {
            const card = this.closest('.info-card');
            if (card) card.style.transform = 'scale(1.02)';
        });
        input.addEventListener('blur', function() {
            const card = this.closest('.info-card');
            if (card) card.style.transform = 'scale(1)';
        });
    });
});

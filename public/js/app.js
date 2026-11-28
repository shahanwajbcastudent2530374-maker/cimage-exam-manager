// ExamManager Pro Client Controller
let state = {
  token: localStorage.getItem('em_pro_token') || '',
  isAdmin: false,
  activeTab: 'setup',
  data: {
    config: {},
    students: [],
    rooms: [],
    subjects: [],
    teachers: [],
    generatedData: null
  },
  selectedSlotIdx: 'all',
  currentReportType: 'door'
};

const $ = id => document.getElementById(id);

// Toast Notification
function toast(msg, type = 'info') {
  const container = $('toast-container');
  if (!container) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `<span>${msg}</span>`;
  container.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    setTimeout(() => t.remove(), 300);
  }, 3500);
}

// Format Date
function formatDate(d) {
  if (!d) return '-';
  const dt = new Date(d);
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

// -------------------------------------------------------------
// API Helper with Auth Header
// -------------------------------------------------------------
async function api(endpoint, options = {}) {
  const headers = options.headers || {};
  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  options.headers = headers;

  try {
    const res = await fetch(endpoint, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed with status ${res.status}`);
    }
    return data;
  } catch (err) {
    throw err;
  }
}

// -------------------------------------------------------------
// Authentication & Modal Dialog
// -------------------------------------------------------------
let pendingAdminTab = 'setup';

function openLoginModal(targetTab = 'setup') {
  pendingAdminTab = targetTab;
  const modal = $('admin-login-modal');
  const pinInput = $('modal-admin-pin');
  const errBox = $('modal-login-error');
  if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }
  if (pinInput) { pinInput.value = ''; }
  if (modal) {
    modal.style.display = 'flex';
    setTimeout(() => { if (pinInput) pinInput.focus(); }, 100);
  }
}

function closeLoginModal() {
  const modal = $('admin-login-modal');
  if (modal) modal.style.display = 'none';
}

function togglePinVisibility() {
  const pinInput = $('modal-admin-pin');
  const btnEye = $('btn-toggle-eye');
  if (!pinInput) return;
  if (pinInput.type === 'password') {
    pinInput.type = 'text';
    if (btnEye) btnEye.textContent = '🔒';
  } else {
    pinInput.type = 'password';
    if (btnEye) btnEye.textContent = '👁️';
  }
}

function fillDefaultPin() {
  const pinInput = $('modal-admin-pin');
  if (pinInput) {
    pinInput.value = 'admin123';
    pinInput.focus();
  }
}

async function submitLoginModal() {
  const pinInput = $('modal-admin-pin');
  const errBox = $('modal-login-error');
  const submitBtn = $('btn-submit-login');
  const pin = pinInput ? pinInput.value.trim() : '';

  if (!pin) {
    if (errBox) {
      errBox.textContent = 'Please enter Master PIN (Default: admin123)';
      errBox.style.display = 'block';
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying PIN...';
  }

  try {
    const res = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin })
    });

    if (res.token) {
      state.token = res.token;
      state.isAdmin = true;
      localStorage.setItem('em_pro_token', res.token);
      toast('Admin login successful! Welcome to Dashboard.', 'success');
      closeLoginModal();
      updateAuthUI();
      await loadSystemState();
      switchTab(pendingAdminTab || 'setup');
    }
  } catch (err) {
    if (errBox) {
      errBox.textContent = err.message || 'Incorrect PIN. Default is admin123';
      errBox.style.display = 'block';
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = '🔓 Login to Dashboard';
    }
  }
}

async function checkAuth() {
  if (!state.token) {
    state.isAdmin = false;
    updateAuthUI();
    return false;
  }

  try {
    const res = await api('/api/auth/verify');
    state.isAdmin = !!res.authenticated;
    if (!state.isAdmin) {
      state.token = '';
      localStorage.removeItem('em_pro_token');
    }
  } catch {
    state.isAdmin = false;
  }
  updateAuthUI();
  return state.isAdmin;
}

function updateAuthUI() {
  const adminBtn = $('btn-admin-auth');
  const adminPill = $('admin-status-pill');

  if (state.isAdmin) {
    if (adminBtn) {
      adminBtn.textContent = 'Admin Logout';
      adminBtn.className = 'btn btn-danger btn-sm';
    }
    if (adminPill) {
      adminPill.textContent = 'Admin Active';
      adminPill.className = 'badge';
      adminPill.style.background = '#10b981';
      adminPill.style.color = '#fff';
    }
  } else {
    if (adminBtn) {
      adminBtn.textContent = 'Admin Login';
      adminBtn.className = 'btn btn-primary btn-sm';
    }
    if (adminPill) {
      adminPill.textContent = 'Public Portal';
      adminPill.className = 'badge';
      adminPill.style.background = '#64748b';
      adminPill.style.color = '#fff';
    }
  }
}

function handleLogin() {
  openLoginModal('setup');
}

function handleLogout() {
  state.token = '';
  state.isAdmin = false;
  localStorage.removeItem('em_pro_token');
  toast('Logged out from Admin session.', 'info');
  updateAuthUI();
  switchTab('student-portal');
}

// -------------------------------------------------------------
// Navigation & Tabs
// -------------------------------------------------------------
function switchTab(tabId) {
  // If not admin and trying to open admin tabs, open login modal
  if (!state.isAdmin && tabId !== 'student-portal') {
    openLoginModal(tabId);
    return;
  }

  state.activeTab = tabId;
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });

  document.querySelectorAll('.tab-content').forEach(p => {
    p.style.display = p.id === `tab-${tabId}` ? 'block' : 'none';
  });

  if (tabId === 'reports') {
    renderReports();
  }
}

// -------------------------------------------------------------
// Data Fetching & Sync
// -------------------------------------------------------------
async function loadSystemState() {
  if (!state.isAdmin) return;
  try {
    const res = await api('/api/exam/state');
    state.data = res;
    populateSetupForm(res.config);
    renderStudentsList();
    renderRoomsList();
    renderSubjectsList();
    renderTeachersList();
    updateDashboardCounters();
  } catch (err) {
    console.error('State load error:', err);
  }
}

function updateDashboardCounters() {
  const sc = state.data.students ? state.data.students.length : 0;
  const rc = state.data.rooms ? state.data.rooms.length : 0;
  const subc = state.data.subjects ? state.data.subjects.length : 0;
  const tc = state.data.teachers ? state.data.teachers.length : 0;

  if ($('count-students')) $('count-students').textContent = sc;
  if ($('count-rooms')) $('count-rooms').textContent = rc;
  if ($('count-subjects')) $('count-subjects').textContent = subc;
  if ($('count-teachers')) $('count-teachers').textContent = tc;

  const totalCap = (state.data.rooms || []).reduce((acc, r) => acc + (r.cap || 0), 0);
  if ($('stat-total-capacity')) $('stat-total-capacity').textContent = totalCap;
  if ($('stat-total-students')) $('stat-total-students').textContent = sc;
}

// -------------------------------------------------------------
// 1. Setup Form
// -------------------------------------------------------------
function populateSetupForm(cfg = {}) {
  if (!cfg) return;
  if ($('cfg-institute')) $('cfg-institute').value = cfg.instituteName || '';
  if ($('cfg-exam-title')) $('cfg-exam-title').value = cfg.examTitle || '';
  if ($('cfg-start-date')) $('cfg-start-date').value = cfg.startDate || '';
  if ($('cfg-invigilators')) $('cfg-invigilators').value = cfg.invigilatorsPerRoom || 2;
  if ($('cfg-skip-sundays')) $('cfg-skip-sundays').checked = !!cfg.skipSundays;

  if ($('cfg-shifts') && cfg.shifts) {
    $('cfg-shifts').value = cfg.shifts.map(s => `${s.name}, ${s.time}`).join('\n');
  }

  if (cfg.rules) {
    if ($('rule-course')) $('rule-course').checked = !!cfg.rules.preventSameCourse;
    if ($('rule-batch')) $('rule-batch').checked = !!cfg.rules.preventSameBatch;
    if ($('rule-session')) $('rule-session').checked = !!cfg.rules.preventSameSession;
    if ($('rule-diagonals')) $('rule-diagonals').checked = !!cfg.rules.checkDiagonals;
  }
}

async function saveConfig() {
  const shiftsRaw = $('cfg-shifts').value.split('\n').map(l => l.trim()).filter(Boolean);
  const shifts = shiftsRaw.map((line, idx) => {
    const parts = line.split(',').map(p => p.trim());
    return {
      id: `shift_${idx + 1}`,
      name: parts[0] || `Shift ${idx + 1}`,
      time: parts[1] || '09:30 AM – 12:30 PM'
    };
  });

  const payload = {
    instituteName: $('cfg-institute').value.trim(),
    examTitle: $('cfg-exam-title').value.trim(),
    startDate: $('cfg-start-date').value,
    invigilatorsPerRoom: parseInt($('cfg-invigilators').value, 10) || 2,
    skipSundays: $('cfg-skip-sundays').checked,
    shifts,
    rules: {
      preventSameCourse: $('rule-course').checked,
      preventSameBatch: $('rule-batch').checked,
      preventSameSession: $('rule-session').checked,
      checkDiagonals: $('rule-diagonals').checked
    }
  };

  try {
    const res = await api('/api/exam/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    state.data.config = res.config;
    toast('Exam configurations saved successfully!', 'success');
  } catch (err) {
    toast(err.message, 'error');
  }
}

// -------------------------------------------------------------
// 2. File Upload Helpers
// -------------------------------------------------------------
function setupUpload(dropzoneId, inputId, endpoint, onSuccess) {
  const dz = $(dropzoneId);
  const input = $(inputId);
  if (!dz || !input) return;

  dz.onclick = () => input.click();

  dz.ondragover = e => {
    e.preventDefault();
    dz.classList.add('dragover');
  };

  dz.ondragleave = () => dz.classList.remove('dragover');

  dz.ondrop = e => {
    e.preventDefault();
    dz.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
      input.files = e.dataTransfer.files;
      uploadFile(input.files[0], endpoint, onSuccess);
    }
  };

  input.onchange = () => {
    if (input.files.length) {
      uploadFile(input.files[0], endpoint, onSuccess);
    }
  };
}

async function uploadFile(file, endpoint, onSuccess) {
  if (!file) return;
  const formData = new FormData();
  formData.append('file', file);

  toast(`Uploading and parsing ${file.name}...`, 'info');

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${state.token}`
      },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    toast(`Successfully imported ${data.count} records!`, 'success');
    if (onSuccess) onSuccess(data);
    updateDashboardCounters();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// -------------------------------------------------------------
// 3. Render Tables (Students, Rooms, Subjects, Faculty)
// -------------------------------------------------------------
function renderStudentsList() {
  const tbody = $('tbody-students');
  if (!tbody) return;
  const list = state.data.students || [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:24px;">No students added yet. Upload an Excel sheet or load sample data.</td></tr>';
    return;
  }

  // Show first 100 with count indicator
  tbody.innerHTML = list.slice(0, 100).map((s, i) => `
    <tr>
      <td><b>${s.roll}</b></td>
      <td>${s.name}</td>
      <td><span class="badge" style="background:var(--primary-light);color:var(--primary)">${s.course}</span></td>
      <td>${s.batch || '-'}</td>
      <td>${s.session || '-'}</td>
    </tr>
  `).join('');

  if (list.length > 100) {
    tbody.innerHTML += `<tr><td colspan="5" style="text-align:center;font-weight:600;color:var(--text-muted);padding:10px;">... and ${list.length - 100} more students</td></tr>`;
  }
}

function renderRoomsList() {
  const tbody = $('tbody-rooms');
  if (!tbody) return;
  const list = state.data.rooms || [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">No rooms configured. Upload room matrix Excel or add rooms.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(r => `
    <tr>
      <td><b>${r.name}</b></td>
      <td>${r.block || 'Main'}</td>
      <td>${r.rows}</td>
      <td>${r.benches}</td>
      <td>${r.seatsPerBench}</td>
      <td><b>${r.cap} Seats</b></td>
    </tr>
  `).join('');
}

function renderSubjectsList() {
  const tbody = $('tbody-subjects');
  if (!tbody) return;
  const list = state.data.subjects || [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:24px;">No subjects added yet.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(sub => `
    <tr>
      <td><span class="badge">${sub.course}</span></td>
      <td><b>${sub.code || '-'}</b></td>
      <td>${sub.subject}</td>
    </tr>
  `).join('');
}

function renderTeachersList() {
  const tbody = $('tbody-teachers');
  if (!tbody) return;
  const list = state.data.teachers || [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:24px;">No invigilators registered yet.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(t => `
    <tr>
      <td><b>${t.name}</b></td>
      <td>${t.dept || 'Academics'}</td>
      <td>${t.maxDuties || 6}</td>
    </tr>
  `).join('');
}

// -------------------------------------------------------------
// 4. Sample Data & Reset
// -------------------------------------------------------------
async function loadSampleData() {
  if (!confirm('Load pre-configured sample data (120 students, 4 rooms, 8 subjects, 8 faculty)?')) return;
  try {
    toast('Loading comprehensive sample dataset...', 'info');
    await api('/api/exam/load-sample', { method: 'POST' });
    toast('Sample data loaded! Generating smart seating...', 'success');
    await loadSystemState();
    await generateSeating();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function resetAllData() {
  if (!confirm('Are you sure you want to RESET all student, room, and seating data? This cannot be undone.')) return;
  try {
    await api('/api/exam/reset', { method: 'POST' });
    toast('System reset complete.', 'info');
    await loadSystemState();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// -------------------------------------------------------------
// 5. Intelligent Seating & Duty Generation
// -------------------------------------------------------------
async function generateSeating() {
  toast('Running Anti-Cheating Seating & Duty Engine...', 'info');
  try {
    const res = await api('/api/exam/generate', { method: 'POST' });
    state.data.generatedData = res.data;

    const sum = res.summary;
    let msg = `Seating complete! Planned ${res.slotsCount} shifts for ${sum.totalStudents} students.`;
    if (sum.isClean) {
      msg += ` ✨ Clean seating! 100% zero cheating conflicts.`;
      toast(msg, 'success');
    } else {
      msg += ` (${sum.totalConflicts} neighbor violations due to single-course imbalance).`;
      toast(msg, 'info');
    }

    switchTab('reports');
  } catch (err) {
    toast(err.message, 'error');
  }
}

// -------------------------------------------------------------
// 6. Reports & Views Engine
// -------------------------------------------------------------
function renderReports() {
  const gen = state.data.generatedData;
  const container = $('reports-render-area');
  const slotSelect = $('report-slot-select');
  if (!container) return;

  if (!gen || !gen.slots || gen.slots.length === 0) {
    container.innerHTML = `
      <div class="card" style="text-align:center;padding:48px;">
        <div style="font-size:40px;margin-bottom:12px;">📋</div>
        <h3>No Seating Plan Generated Yet</h3>
        <p class="card-desc">Add students, rooms, subjects and click "Generate Seating Plan" to view door notices, attendance sheets, and maps.</p>
        <button class="btn btn-primary" style="margin-top:16px;" onclick="generateSeating()">Generate Now</button>
      </div>
    `;
    return;
  }

  // Populate Slot Dropdown
  if (slotSelect) {
    const prev = slotSelect.value;
    slotSelect.innerHTML = '<option value="all">All Shifts & Sessions</option>' + 
      gen.slots.map((s, i) => `<option value="${i}">${s.formattedDate} — ${s.shift.name} (${s.shift.time})</option>`).join('');
    if (prev) slotSelect.value = prev;
    state.selectedSlotIdx = slotSelect.value;
  }

  const selectedSlots = state.selectedSlotIdx === 'all' 
    ? gen.slots 
    : [gen.slots[parseInt(state.selectedSlotIdx, 10)]];

  const cfg = state.data.config || {};
  let html = '';

  const reportType = state.currentReportType;

  // VIEW 1: DOOR NOTICE (Print-Ready For Pasting on Doors)
  if (reportType === 'door') {
    selectedSlots.forEach(slot => {
      slot.rooms.forEach(rmData => {
        const sortedSeats = [...rmData.seatAllocations].sort((a, b) => 
          a.student.roll.localeCompare(b.student.roll, undefined, { numeric: true })
        );

        html += `
          <div class="card print-sheet" style="margin-bottom:24px;">
            <div style="text-align:center;border-bottom:2px solid var(--text-main);padding-bottom:12px;margin-bottom:16px;">
              <h2 style="font-size:20px;font-weight:800;">${cfg.instituteName || 'COLLEGE EXAMINATION CELL'}</h2>
              <h3 style="font-size:15px;color:var(--text-muted);">${cfg.examTitle || 'SEMESTER EXAMINATIONS'}</h3>
              <div style="margin-top:8px;font-size:16px;font-weight:700;color:var(--primary);">
                ROOM SEATING NOTICE — HALL: ${rmData.room.name} (${rmData.room.block || 'Main'})
              </div>
              <div style="font-size:13px;font-weight:600;margin-top:4px;">
                ${slot.formattedDate} | ${slot.shift.name} (${slot.shift.time})
              </div>
            </div>

            <div class="table-responsive">
              <table>
                <thead>
                  <tr>
                    <th style="width:25%;">Roll Number</th>
                    <th style="width:30%;">Student Name</th>
                    <th style="width:20%;">Course / Branch</th>
                    <th style="width:12%;text-align:center;">Seat No</th>
                    <th style="width:13%;text-align:center;">Row / Bench</th>
                  </tr>
                </thead>
                <tbody>
                  ${sortedSeats.map(item => `
                    <tr>
                      <td><b style="font-size:15px;letter-spacing:0.5px;">${item.student.roll}</b></td>
                      <td>${item.student.name}</td>
                      <td><span class="badge">${item.student.course}</span></td>
                      <td style="text-align:center;font-size:16px;font-weight:800;color:var(--primary);">${item.seatNo}</td>
                      <td style="text-align:center;font-weight:600;">Row ${item.row} (B-${item.bench})</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:20px;font-size:12px;color:var(--text-muted);">
              <span>Total Candidates in Room: <b>${sortedSeats.length}</b></span>
              <span>Invigilators on Duty: <b>${(rmData.invigilators || []).join(', ')}</b></span>
            </div>
          </div>
        `;
      });
    });
  }

  // VIEW 2: OFFICIAL ATTENDANCE SHEET
  else if (reportType === 'att') {
    selectedSlots.forEach(slot => {
      slot.rooms.forEach(rmData => {
        html += `
          <div class="card print-sheet" style="margin-bottom:24px;">
            <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:12px;margin-bottom:16px;">
              <h2 style="font-size:18px;font-weight:800;">${cfg.instituteName || 'COLLEGE EXAMINATION CELL'}</h2>
              <div style="font-size:14px;font-weight:600;">${cfg.examTitle || 'SEMESTER EXAMINATIONS'}</div>
              <h3 style="font-size:16px;font-weight:800;margin-top:6px;text-decoration:underline;">CANDIDATE ATTENDANCE & VERIFICATION SHEET</h3>
              <div style="display:flex;justify-content:space-around;margin-top:8px;font-size:13px;font-weight:600;">
                <span>Date: <b>${slot.formattedDate}</b></span>
                <span>Shift: <b>${slot.shift.name} (${slot.shift.time})</b></span>
                <span>Room: <b>${rmData.room.name}</b></span>
              </div>
            </div>

            <div class="table-responsive">
              <table>
                <thead>
                  <tr>
                    <th style="width:8%;text-align:center;">Seat</th>
                    <th style="width:20%;">Roll Number</th>
                    <th style="width:24%;">Candidate Name</th>
                    <th style="width:14%;">Course</th>
                    <th style="width:18%;">Answer Booklet No.</th>
                    <th style="width:16%;text-align:center;">Student Signature</th>
                  </tr>
                </thead>
                <tbody>
                  ${rmData.seatAllocations.map(s => `
                    <tr>
                      <td style="text-align:center;font-weight:700;">${s.seatNo}</td>
                      <td><b>${s.student.roll}</b></td>
                      <td>${s.student.name}</td>
                      <td>${s.student.course}</td>
                      <td style="border-bottom:1px solid #000;"></td>
                      <td style="border-bottom:1px solid #000;"></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>

            <div style="display:flex;justify-content:space-between;margin-top:24px;padding:12px;border:1px solid #000;border-radius:6px;font-size:13px;font-weight:600;">
              <div>Total Registered: <b>${rmData.seatAllocations.length}</b></div>
              <div>Present: ________</div>
              <div>Absent: ________</div>
              <div>Unfair Means (UFM): ________</div>
            </div>

            <div style="display:flex;justify-content:space-between;margin-top:40px;font-size:13px;font-weight:600;">
              <div>Invigilator 1 Signature: __________________<br><small>(${rmData.invigilators ? rmData.invigilators[0] || 'Name' : 'Name'})</small></div>
              <div>Invigilator 2 Signature: __________________<br><small>(${rmData.invigilators ? rmData.invigilators[1] || 'Name' : 'Name'})</small></div>
              <div>Centre Superintendent: __________________</div>
            </div>
          </div>
        `;
      });
    });
  }

  // VIEW 3: VISUAL 2D SEAT MAP
  else if (reportType === 'map') {
    selectedSlots.forEach(slot => {
      slot.rooms.forEach(rmData => {
        html += `
          <div class="card print-sheet" style="margin-bottom:24px;">
            <div style="text-align:center;margin-bottom:16px;">
              <h3>Seat Map: ${rmData.room.name}</h3>
              <p class="card-desc">${slot.formattedDate} — ${slot.shift.name} | Total Capacity: ${rmData.room.cap}</p>
              <div style="background:#e2e8f0;border-radius:6px;padding:6px;font-weight:700;font-size:12px;margin:12px auto;max-width:300px;letter-spacing:1px;">
                BLACKBOARD / TEACHER PODIUM (FRONT)
              </div>
            </div>

            <div class="table-responsive">
              <table style="text-align:center;font-size:11.5px;">
                <tbody>
                  ${rmData.grid.map((rowArr, rIdx) => `
                    <tr>
                      <td style="font-weight:700;background:var(--bg);width:50px;">Row ${rIdx + 1}</td>
                      ${rowArr.map((st, cIdx) => {
                        const isRightBenchSide = (cIdx % rmData.room.seatsPerBench) === (rmData.room.seatsPerBench - 1);
                        const borderStyle = isRightBenchSide && cIdx < rmData.room.cols - 1 
                          ? 'border-right: 3px double var(--border-focus);' 
                          : '';

                        if (!st) {
                          return `<td style="color:var(--text-muted);background:var(--bg);${borderStyle}">- Vacant -</td>`;
                        }

                        return `
                          <td style="padding:8px 4px;${borderStyle}" class="seat-cell occupied">
                            <b>${st.roll}</b><br>
                            <span class="badge" style="font-size:10px;">${st.course}</span>
                          </td>
                        `;
                      }).join('')}
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      });
    });
  }

  // VIEW 4: FACULTY DUTY ROSTER
  else if (reportType === 'duty') {
    const dutyCounts = gen.dutyCounts || {};
    html += `
      <div class="card print-sheet">
        <div style="text-align:center;border-bottom:2px solid var(--text-main);padding-bottom:12px;margin-bottom:16px;">
          <h2 style="font-size:20px;font-weight:800;">${cfg.instituteName || 'COLLEGE'}</h2>
          <h3>INVIGILATION DUTY ROSTER</h3>
        </div>

        <div class="table-responsive">
          <table>
            <thead>
              <tr>
                <th>Date & Shift</th>
                <th>Room No</th>
                <th>Assigned Invigilators</th>
              </tr>
            </thead>
            <tbody>
              ${selectedSlots.map(slot => 
                slot.rooms.map(rm => `
                  <tr>
                    <td><b>${slot.formattedDate}</b> (${slot.shift.name})</td>
                    <td><b>${rm.room.name}</b></td>
                    <td>${(rm.invigilators || []).map(t => `<span class="badge" style="margin-right:6px;">${t}</span>`).join('')}</td>
                  </tr>
                `).join('')
              ).join('')}
            </tbody>
          </table>
        </div>

        <h4 style="margin-top:24px;margin-bottom:10px;">Duty Count Summary Per Teacher</h4>
        <div class="grid-3">
          ${Object.entries(dutyCounts).map(([name, count]) => `
            <div class="stat-card">
              <div class="stat-icon">👨‍🏫</div>
              <div>
                <div class="stat-val">${count} Duties</div>
                <div class="stat-lbl">${name}</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // VIEW 5: DESK SLIPS (Cut-outs to paste on student desks)
  else if (reportType === 'desk-slips') {
    selectedSlots.forEach(slot => {
      slot.rooms.forEach(rmData => {
        html += `
          <div class="print-sheet" style="margin-bottom:24px;">
            <h3 class="no-print" style="margin-bottom:12px;">Desk Slips: Room ${rmData.room.name}</h3>
            <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(260px, 1fr));gap:12px;">
              ${rmData.seatAllocations.map(s => `
                <div style="border:1.5px dashed #000;border-radius:6px;padding:12px;background:#fff;color:#000;">
                  <div style="font-size:11px;font-weight:800;text-align:center;border-bottom:1px solid #ddd;padding-bottom:4px;margin-bottom:6px;">
                    ${cfg.instituteName || 'EXAMINATION CELL'}
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <div>
                      <div style="font-size:10px;color:#555;">SEAT NUMBER</div>
                      <div style="font-size:22px;font-weight:900;color:#2563eb;">#${s.seatNo}</div>
                    </div>
                    <div style="text-align:right;">
                      <div style="font-size:10px;color:#555;">ROOM</div>
                      <div style="font-size:16px;font-weight:800;">${rmData.room.name}</div>
                    </div>
                  </div>
                  <div style="margin-top:6px;font-size:14px;font-weight:800;">Roll: ${s.student.roll}</div>
                  <div style="font-size:12px;">${s.student.name}</div>
                  <div style="font-size:11px;color:#444;margin-top:4px;">Row ${s.row} | Bench ${s.bench} (${s.side}) | ${s.student.course}</div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      });
    });
  }

  container.innerHTML = html;
}

// -------------------------------------------------------------
// 7. Student Public Portal Lookup
// -------------------------------------------------------------
async function searchStudentSeat() {
  const query = $('student-search-input').value.trim();
  const resContainer = $('student-search-result');
  if (!query) {
    toast('Please enter your Roll Number', 'error');
    return;
  }

  resContainer.innerHTML = '<div style="text-align:center;padding:20px;color:var(--text-muted);">Searching examination registry...</div>';

  try {
    const res = await api(`/api/public/find-seat?roll=${encodeURIComponent(query)}`);
    if (!res.results || res.results.length === 0) {
      resContainer.innerHTML = `<div class="card" style="text-align:center;color:var(--danger);padding:24px;">No examination records found for Roll Number <b>${query}</b>.</div>`;
      return;
    }

    resContainer.innerHTML = res.results.map(item => `
      <div class="hall-ticket-card" id="student-pass-${item.student.roll}">
        <div class="hall-ticket-header">
          <h2 style="font-size:18px;font-weight:900;">${item.instituteName || 'COLLEGE EXAMINATION CELL'}</h2>
          <h3 style="font-size:14px;color:#475569;">${item.examTitle || 'SEMESTER EXAMINATIONS'}</h3>
          <div style="margin-top:6px;font-weight:700;font-size:15px;color:#2563eb;">OFFICIAL CANDIDATE DESK & SEAT PASS</div>
        </div>

        <div class="hall-grid">
          <div>
            <div style="font-size:11px;color:#64748b;font-weight:600;">CANDIDATE NAME</div>
            <div style="font-size:15px;font-weight:700;">${item.student.name}</div>
          </div>
          <div>
            <div style="font-size:11px;color:#64748b;font-weight:600;">ROLL NUMBER</div>
            <div style="font-size:16px;font-weight:800;color:#2563eb;">${item.student.roll}</div>
          </div>
          <div>
            <div style="font-size:11px;color:#64748b;font-weight:600;">COURSE / BRANCH</div>
            <div style="font-size:14px;font-weight:600;">${item.student.course} (${item.student.session || 'Current'})</div>
          </div>
          <div>
            <div style="font-size:11px;color:#64748b;font-weight:600;">EXAM DATE & TIME</div>
            <div style="font-size:14px;font-weight:700;">${item.date} — ${item.time}</div>
          </div>
        </div>

        <div class="hall-seat-badge">
          <div style="font-size:12px;font-weight:600;letter-spacing:1px;">EXAMINATION SEAT ALLOTMENT</div>
          <div style="font-size:28px;font-weight:900;margin:6px 0;">SEAT #${item.seatNo}</div>
          <div style="font-size:16px;font-weight:700;">ROOM: ${item.room} (${item.block})</div>
          <div style="font-size:13px;font-weight:600;margin-top:4px;">Position: Row ${item.row}, Bench ${item.bench} (${item.side} Side)</div>
        </div>

        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px;font-size:12px;margin-bottom:16px;">
          <b>Paper Details:</b> ${item.subject} ${item.subjectCode ? `(${item.subjectCode})` : ''}<br>
          <b>Reporting Time:</b> Please report 20 minutes prior to exam commencement. Carry your College ID card.
        </div>

        <div style="text-align:center;" class="no-print">
          <button class="btn btn-primary" onclick="window.print()">Print Examination Slip (PDF)</button>
        </div>
      </div>
    `).join('');
  } catch (err) {
    resContainer.innerHTML = `<div class="card" style="text-align:center;color:var(--danger);padding:24px;">${err.message}</div>`;
  }
}

function copyShareableLink() {
  const url = window.location.origin + window.location.pathname + '#student';
  navigator.clipboard.writeText(url).then(() => {
    toast('Public Student Portal link copied! Share this link with students.', 'success');
  }).catch(() => {
    prompt('Share this link with students:', url);
  });
}

// -------------------------------------------------------------
// Initialization
// -------------------------------------------------------------
document.addEventListener('DOMContentLoaded', async () => {
  // Check URL hash for direct student portal navigation
  if (window.location.hash === '#student') {
    switchTab('student-portal');
  }

  // Setup file dropzones
  setupUpload('dz-students', 'file-students', '/api/exam/upload-students', () => {
    loadSystemState();
  });
  setupUpload('dz-rooms', 'file-rooms', '/api/exam/upload-rooms', () => {
    loadSystemState();
  });
  setupUpload('dz-subjects', 'file-subjects', '/api/exam/upload-subjects', () => {
    loadSystemState();
  });
  setupUpload('dz-teachers', 'file-teachers', '/api/exam/upload-teachers', () => {
    loadSystemState();
  });

  // Dynamic event listeners (guaranteed click handling)
  const btnAdmin = $('btn-admin-auth');
  if (btnAdmin) {
    btnAdmin.addEventListener('click', e => {
      e.preventDefault();
      if (state.isAdmin) handleLogout();
      else handleLogin();
    });
  }

  const btnShare = $('btn-share-link');
  if (btnShare) {
    btnShare.addEventListener('click', e => {
      e.preventDefault();
      copyShareableLink();
    });
  }

  const btnFind = $('btn-find-seat');
  if (btnFind) {
    btnFind.addEventListener('click', e => {
      e.preventDefault();
      searchStudentSeat();
    });
  }

  // Attach direct click listeners to all tab buttons
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      const tabId = btn.dataset.tab;
      if (tabId) switchTab(tabId);
    });
  });

  // Check auth
  await checkAuth();

  // If authenticated, load data
  if (state.isAdmin) {
    await loadSystemState();
  }

  // Handle Enter key on student search
  const studentSearchInput = $('student-search-input');
  if (studentSearchInput) {
    studentSearchInput.addEventListener('keypress', e => {
      if (e.key === 'Enter') searchStudentSeat();
    });
  }

  // Handle Enter key on Admin PIN modal input
  const modalPinInput = $('modal-admin-pin');
  if (modalPinInput) {
    modalPinInput.addEventListener('keypress', e => {
      if (e.key === 'Enter') submitLoginModal();
    });
  }

  // Handle ESC key to close modal
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeLoginModal();
  });
});

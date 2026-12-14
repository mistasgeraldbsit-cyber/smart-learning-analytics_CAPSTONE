"use strict";

if ("scrollRestoration" in history) history.scrollRestoration = "manual";

const programOfferings = [
  {
    college: "College of Arts and Sciences",
    programs: ["Bachelor of Science in Psychology", "Bachelor of Arts in Communication"]
  },
  {
    college: "College of Business Administration",
    programs: [
      "Bachelor of Science in Business Administration - Operations Management",
      "Bachelor of Science in Business Administration - Marketing Management",
      "Bachelor of Science in Business Administration - Human Resource Development Management"
    ]
  },
  {
    college: "College of Accountancy",
    programs: ["Bachelor of Science in Accountancy"]
  },
  {
    college: "College of Criminal Justice",
    programs: ["Bachelor of Science in Criminology"]
  },
  {
    college: "College of Information Technology and Computer Studies",
    programs: [
      "Bachelor of Science in Information Technology",
      "Bachelor of Science in Computer Science",
      "Associate in Computer Technology (2-year course)"
    ]
  },
  {
    college: "College of Teacher Education",
    programs: [
      "Bachelor of Elementary Education - General Education",
      "Bachelor of Elementary Education - Early Childhood Education",
      "Bachelor of Elementary Education - Special Needs Education",
      "Bachelor of Secondary Education - English",
      "Bachelor of Secondary Education - Filipino",
      "Bachelor of Secondary Education - Mathematics",
      "Bachelor of Secondary Education - Physical Education",
      "Bachelor of Secondary Education - Science",
      "Bachelor of Secondary Education - Social Studies"
    ]
  },
  {
    college: "Institute of Public Policy and Governance",
    programs: ["Bachelor of Arts in Political Science"]
  }
];

const gradeComponentWeights = [
  { key: "exam", weight: 25 },
  { key: "performance", weight: 25 },
  { key: "activities", weight: 15 },
  { key: "quiz", weight: 20 },
  { key: "attendance", weight: 15 }
];

const avatarColors = ["", "avatar-green", "avatar-blue", "avatar-amber"];
let students = [];
let accounts = [];
let currentUser = null;
let editingStudentId = null;
let toastTimer;
let csrfToken = "";
let serverReady = false;

async function apiRequest(action, options = {}) {
  const method = options.method || "GET";
  const headers = {};
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = csrfToken;
  }
  const response = await fetch(`api/index.php?action=${encodeURIComponent(action)}`, {
    method,
    credentials: "same-origin",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const responseText = await response.text();
  let payload = {};
  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch (error) {
      console.error("The XAMPP API returned invalid JSON:", error);
      throw new Error("The server returned an invalid response. Check the PHP error log.");
    }
  }
  if (payload.csrfToken) csrfToken = payload.csrfToken;
  if (!response.ok) throw new Error(payload.error || `The server returned status ${response.status}.`);
  return payload;
}

async function loadStudentsFromApi() {
  const result = await apiRequest("students");
  if (!Array.isArray(result.students) || result.students.some(student => !isValidStudent(student))) {
    throw new Error("The server returned student data in an unexpected format.");
  }
  return result.students;
}

async function loadAccountsFromApi() {
  const result = await apiRequest("accounts");
  if (!Array.isArray(result.accounts)) throw new Error("The server returned account data in an unexpected format.");
  return result.accounts;
}

function isValidStudent(student) {
  return student && typeof student.id === "string" && typeof student.name === "string" &&
    typeof student.program === "string" && typeof student.year === "string" &&
    (typeof student.section === "undefined" || typeof student.section === "string") &&
    (typeof student.subject === "undefined" || typeof student.subject === "string") &&
    isValidOptionalMetric(student.primaryGrade, value => value >= 0 && value <= 100) &&
    (typeof student.subjectGrades === "undefined" ||
      Array.isArray(student.subjectGrades) && student.subjectGrades.every(isValidSubjectGrade)) &&
    isValidOptionalMetric(student.grade, value => value >= 0 && value <= 100) &&
    isValidOptionalMetric(student.attendance, value => value >= 0 && value <= 100) &&
    isValidOptionalMetric(student.missing, value => Number.isInteger(value) && value >= 0) &&
    (typeof student.gradeComponents === "undefined" || isValidGradeComponents(student.gradeComponents));
}

function isValidSubjectGrade(entry) {
  return entry && typeof entry.subject === "string" && entry.subject.trim().length > 0 &&
    entry.subject.trim().length <= 80 &&
    isValidOptionalMetric(entry.grade, value => value >= 0 && value <= 100) &&
    (typeof entry.gradeComponents === "undefined" || isValidGradeComponents(entry.gradeComponents)) &&
    (Number.isFinite(entry.grade) || typeof entry.gradeComponents !== "undefined");
}

function averageStudentGrade(primaryGrade, subjectGrades) {
  const grades = [
    ...(Number.isFinite(primaryGrade) ? [primaryGrade] : []),
    ...(Array.isArray(subjectGrades) ? subjectGrades.map(entry => entry.grade).filter(Number.isFinite) : [])
  ];
  if (!grades.length) return null;
  return Math.round((grades.reduce((sum, grade) => sum + grade, 0) / grades.length) * 10) / 10;
}

function readAdditionalSubjectGrades() {
  return readAdditionalSubjectGradeRows()
    .filter(entry => entry.subject || hasGradeComponentInput(entry.gradeComponents) || Number.isFinite(entry.grade))
    .map(({ row, ...entry }) => entry);
}

function readAdditionalSubjectGradeRows() {
  return Array.from(document.querySelectorAll("#additionalSubjectGrades .subject-grade-entry")).map(row => {
    const components = readGradeComponents(row.querySelector("[data-grade-fields]"));
    const computedGrade = computeWeightedGrade(components);
    const savedGrade = row.dataset.existingGrade ? Number(row.dataset.existingGrade) : null;
    return {
      row,
      subject: row.querySelector('[data-subject-grade-field="subject"]').value.trim(),
      grade: computedGrade !== null ? computedGrade : savedGrade,
      gradeComponents: components,
      computedGrade,
      savedGrade
    };
  });
}

function hasGradeComponentInput(components) {
  const scoreTotalHasInput = component => component &&
    (Number.isFinite(component.score) || Number.isFinite(component.total) || component.missing === true);
  return scoreTotalHasInput(components.exam) ||
    Number.isFinite(components.performance) ||
    Number.isFinite(components.attendance) ||
    components.activities.some(scoreTotalHasInput) ||
    components.quiz.some(scoreTotalHasInput);
}

function hasValidSubjectGrades(primarySubject, subjectGrades) {
  const seen = new Set(primarySubject ? [primarySubject.trim().toLowerCase()] : []);
  return subjectGrades.every(entry => {
    if (!isValidSubjectGrade(entry)) return false;
    const key = entry.subject.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function averageSubjectAttendance(primaryComponents, subjectGrades, fallback = null) {
  const attendances = [
    primaryComponents && primaryComponents.attendance,
    ...subjectGrades.map(entry => entry.gradeComponents && entry.gradeComponents.attendance)
  ].filter(Number.isFinite);
  if (!attendances.length) return fallback;
  return Math.round((attendances.reduce((sum, value) => sum + value, 0) / attendances.length) * 10) / 10;
}

function totalStudentMissingWork(primaryComponents, subjectGrades) {
  return (primaryComponents ? missingWorkCount(primaryComponents) : 0) +
    subjectGrades.reduce((sum, entry) =>
      sum + (entry.gradeComponents ? missingWorkCount(entry.gradeComponents) : 0), 0);
}

function studentMissingWorkCount(student, legacyCount = null) {
  const records = getStudentSubjectRecords(student);
  const hasComponentData = records.some(record => record.gradeComponents);
  if (hasComponentData) {
    return records.reduce((total, record) =>
      total + missingWorkCount(record.gradeComponents || blankGradeComponents()), 0);
  }
  return Number.isFinite(legacyCount) ? legacyCount : null;
}

function isValidOptionalMetric(value, isValid) {
  return value === null || typeof value === "undefined" ||
    (Number.isFinite(value) && isValid(value));
}

function isValidGradeComponents(components) {
  if (!components || typeof components !== "object" || Array.isArray(components)) return false;
  if (isLegacyGradeComponents(components)) return true;
  return isValidScoreTotal(components.exam) &&
    isValidOptionalMetric(components.performance, value => value >= 0 && value <= 100) &&
    Array.isArray(components.activities) && components.activities.every(isValidScoreTotal) &&
    Array.isArray(components.quiz) && components.quiz.every(isValidScoreTotal) &&
    isValidOptionalMetric(components.attendance, value => value >= 0 && value <= 100);
}

function isLegacyGradeComponents(components) {
  return gradeComponentWeights.every(({ key }) =>
    isValidOptionalMetric(components[key], value => value >= 0 && value <= 100)
  );
}

function isValidScoreTotal(component) {
  return component && typeof component === "object" && !Array.isArray(component) &&
    isValidOptionalMetric(component.score, value => value >= 0) &&
    isValidOptionalMetric(component.total, value => value > 0) &&
    (typeof component.missing === "undefined" || typeof component.missing === "boolean") &&
    !(component.missing === true && (Number.isFinite(component.score) || Number.isFinite(component.total))) &&
    !(Number.isFinite(component.score) && Number.isFinite(component.total) && component.score > component.total);
}

function normalizeGradeComponents(components) {
  if (!isLegacyGradeComponents(components)) return components;
  const scoreTotal = value => Number.isFinite(value)
    ? { score: value, total: 100, missing: false }
    : { score: null, total: null, missing: false };
  const entries = value => Number.isFinite(value) ? [scoreTotal(value)] : [];
  return {
    exam: scoreTotal(components.exam),
    performance: Number.isFinite(components.performance) ? components.performance : null,
    activities: entries(components.activities),
    quiz: entries(components.quiz),
    attendance: Number.isFinite(components.attendance) ? components.attendance : null
  };
}

function readOptionalNumber(input) {
  const value = input.value.trim();
  return value ? Number(value) : null;
}

function readGradeComponents(fields) {
  const readField = name => readOptionalNumber(fields.querySelector(`[data-component-field="${name}"]`));
  const readEntries = category => Array.from(
    fields.querySelector(`[data-grade-entry-list="${category}"]`).querySelectorAll(".grade-entry-row")
  ).map(row => ({
    score: readOptionalNumber(row.querySelector('[data-entry-field="score"]')),
    total: readOptionalNumber(row.querySelector('[data-entry-field="total"]')),
    missing: row.querySelector('[data-entry-field="missing"]').checked
  }));
  return {
    exam: {
      score: readField("exam-score"),
      total: readField("exam-total"),
      missing: fields.querySelector('[data-component-field="exam-missing"]').checked
    },
    performance: readField("performance"),
    activities: readEntries("activities"),
    quiz: readEntries("quiz"),
    attendance: readField("attendance")
  };
}

function getPrimaryGradeFields() {
  return document.querySelector("#primaryGradeComponents [data-grade-fields]");
}

function scorePercentage(component) {
  if (component && component.missing === true) return 50;
  return isValidScoreTotal(component) && Number.isFinite(component.score) && Number.isFinite(component.total)
    ? component.score / component.total * 100
    : null;
}

function entriesPercentage(entries) {
  if (!entries.length) return null;
  const hasMissingEntry = entries.some(entry => entry.missing === true);
  if (hasMissingEntry) {
    const percentages = entries.map(entry => entry.missing === true
      ? 50
      : scorePercentage(entry));
    return percentages.every(Number.isFinite)
      ? percentages.reduce((sum, value) => sum + value, 0) / percentages.length
      : null;
  }
  if (!entries.every(entry =>
    isValidScoreTotal(entry) && Number.isFinite(entry.score) && Number.isFinite(entry.total)
  )) return null;
  const score = entries.reduce((sum, entry) => sum + entry.score, 0);
  const total = entries.reduce((sum, entry) => sum + entry.total, 0);
  return Number.isFinite(score) && Number.isFinite(total) && total > 0 ? score / total * 100 : null;
}

function missingWorkCount(components) {
  const activityCount = Array.isArray(components.activities)
    ? components.activities.filter(entry => entry.missing === true).length
    : 0;
  const quizCount = Array.isArray(components.quiz)
    ? components.quiz.filter(entry => entry.missing === true).length
    : 0;
  return (components.exam && components.exam.missing === true ? 1 : 0) + activityCount + quizCount;
}

function computeWeightedGrade(components) {
  const percentages = {
    exam: scorePercentage(components.exam),
    performance: components.performance,
    activities: entriesPercentage(components.activities),
    quiz: entriesPercentage(components.quiz),
    attendance: components.attendance
  };
  if (!gradeComponentWeights.every(({ key }) => Number.isFinite(percentages[key]))) return null;
  const weightedScore = gradeComponentWeights.reduce(
    (total, { key, weight }) => total + percentages[key] * weight,
    0
  ) / 100;
  return Math.round(weightedScore * 10) / 10;
}

function updateGradePreview(currentGrade) {
    const primaryComponents = readGradeComponents(getPrimaryGradeFields());
    const computedGrade = computeWeightedGrade(primaryComponents);
  const preview = document.getElementById("gradePreview");
    const additionalGrades = readAdditionalSubjectGrades();
  const primaryGrade = computedGrade !== null ? computedGrade : currentGrade;
  const overallGrade = averageStudentGrade(primaryGrade, additionalGrades);
    const subjectCount = additionalGrades.filter(entry => Number.isFinite(entry.grade)).length +
      (Number.isFinite(primaryGrade) ? 1 : 0);
    document.getElementById("missingWorkPreview").textContent =
      `Missing work across all subjects: ${totalStudentMissingWork(primaryComponents, additionalGrades)}`;
    if (Number.isFinite(overallGrade)) {
      const primaryStatus = Number.isFinite(computedGrade)
        ? `Primary subject: ${computedGrade.toFixed(1)}%`
        : Number.isFinite(currentGrade)
          ? `Primary subject currently: ${currentGrade.toFixed(1)}%`
          : "Primary subject grade not recorded";
      preview.textContent = `${primaryStatus} · Overall average (${subjectCount} recorded subject${subjectCount === 1 ? "" : "s"}): ${overallGrade.toFixed(1)}%`;
  } else {
      preview.textContent = "Complete all grade components to calculate subject grades.";
    }

    readAdditionalSubjectGradeRows().forEach(entry => {
      const subjectPreview = entry.row.querySelector("[data-subject-grade-preview]");
      const subjectMissingPreview = entry.row.querySelector("[data-subject-missing-preview]");
      subjectMissingPreview.textContent = `Missing work marked: ${missingWorkCount(entry.gradeComponents)}`;
      if (Number.isFinite(entry.computedGrade)) {
        subjectPreview.textContent =
          `Computed weighted grade: ${entry.computedGrade.toFixed(1)}% · Numerical grade: ${numericalGrade(entry.computedGrade)}`;
      } else if (Number.isFinite(entry.savedGrade)) {
        subjectPreview.textContent =
          `Saved grade: ${entry.savedGrade.toFixed(1)}% · Complete all components to recalculate.`;
      } else {
        subjectPreview.textContent = "Complete all components to calculate this subject grade.";
      }
    });
}

function accountIdentifier(account) {
  return account.role === "student" ? account.studentId : account.email;
}

function isStaffRole(role) {
  return role === "administrator" || role === "faculty";
}

function showAuthError(message) {
  const error = document.getElementById("authError");
  error.textContent = message;
  error.classList.remove("hidden");
}

function updateLoginIdentifier() {
  const role = document.getElementById("loginRole").value;
  const isStudent = role === "student";
  const label = document.querySelector("#loginIdentifierField span");
  const input = document.getElementById("loginIdentifier");
  const footnote = document.getElementById("authFootnote");
  label.textContent = isStudent ? "Student number" : "Email address";
  input.type = isStudent ? "text" : "email";
  input.maxLength = isStudent ? 24 : 254;
  input.placeholder = isStudent ? "Enter your student number" : "Enter your email";
  input.autocomplete = isStudent ? "username" : "email";

  if (isStudent) {
    footnote.textContent = "Sign in with the student number and password assigned by your administrator.";
  } else {
    footnote.textContent = "Use the administrator or faculty email and password created for this system.";
  }
}

function setAuthPasswordVisibility(visible) {
  const input = document.getElementById("authPassword");
  const toggle = document.getElementById("authPasswordToggle");
  input.type = visible ? "text" : "password";
  toggle.textContent = visible ? "Hide" : "Show";
  toggle.setAttribute("aria-label", visible ? "Hide password" : "Show password");
  toggle.setAttribute("aria-pressed", String(visible));
}

function renderAccounts() {
  const rows = document.getElementById("accountRows");
  if (!currentUser || !isStaffRole(currentUser.role)) {
    rows.replaceChildren();
    document.getElementById("accountResultCount").textContent = "";
    document.getElementById("accountEmpty").classList.add("hidden");
    return;
  }
  const query = document.getElementById("accountSearch").value.trim().toLowerCase();
  const sorted = [...accounts]
    .filter(account => !query || `${accountIdentifier(account)} ${account.role}`.toLowerCase().includes(query))
    .sort((a, b) => accountIdentifier(a).localeCompare(accountIdentifier(b)));
  rows.innerHTML = sorted.map(account => {
    const accountActions = account.role === "student" && account.studentId
      ? `<button class="row-action" type="button" data-edit-password="${escapeHtml(account.studentId)}" aria-label="Edit password for ${escapeHtml(account.studentId)}">Edit password</button>`
      : "—";
    return `<tr><td>${escapeHtml(accountIdentifier(account))}</td><td>${escapeHtml(account.role[0].toUpperCase() + account.role.slice(1))}</td><td>${accountActions}</td></tr>`;
  }).join("");
  document.getElementById("accountResultCount").textContent = `${sorted.length} ${sorted.length === 1 ? "account" : "accounts"}`;
  document.getElementById("accountEmpty").textContent = accounts.length
    ? "No accounts match your search."
    : "No accounts have been created.";
  document.getElementById("accountEmpty").classList.toggle("hidden", sorted.length > 0);
}

function openEditPasswordDialog(studentId) {
  if (!currentUser || !isStaffRole(currentUser.role)) {
    showToast("Only administrators and faculty can edit student passwords.");
    return;
  }
  const account = accounts.find(item => item.role === "student" && item.studentId === studentId);
  if (!account) {
    showToast("That student account could not be found.");
    return;
  }
  const form = document.getElementById("editAccountPasswordForm");
  form.reset();
  form.elements.namedItem("studentId").value = studentId;
  document.getElementById("editAccountPasswordError").classList.add("hidden");
  const passwordInput = form.elements.namedItem("newPassword");
  const confirmInput = form.elements.namedItem("confirmPassword");
  passwordInput.type = "password";
  confirmInput.type = "password";
  const toggle = document.getElementById("editAccountPasswordToggle");
  toggle.textContent = "Show";
  toggle.setAttribute("aria-label", "Show new password");
  toggle.setAttribute("aria-pressed", "false");
  document.getElementById("editAccountPasswordDialog").showModal();
  passwordInput.focus();
}

async function updateStudentPassword(studentId, password) {
  if (!currentUser || !isStaffRole(currentUser.role)) {
    throw new Error("Only administrators and faculty can edit student passwords.");
  }
  const account = accounts.find(item => item.role === "student" && item.studentId === studentId);
  if (!account) {
    throw new Error("That student account could not be found.");
  }
  await apiRequest("update-password", {
    method: "POST",
    body: { studentId, password }
  });
  showToast(`Password updated for ${studentId}.`);
  return true;
}

function populateProgramOptions(selectedProgram = "") {
  const select = document.querySelector('#studentForm [name="program"]');
  const groups = programOfferings.map(({ college, programs }) =>
    `<optgroup label="${escapeHtml(college)}">${programs.map(program =>
      `<option value="${escapeHtml(program)}">${escapeHtml(program)}</option>`
    ).join("")}</optgroup>`
  ).join("");
  const isOffered = programOfferings.some(({ programs }) => programs.includes(selectedProgram));
  const existingProgram = selectedProgram && !isOffered
    ? `<optgroup label="Existing student program"><option value="${escapeHtml(selectedProgram)}">${escapeHtml(selectedProgram)}</option></optgroup>`
    : "";
  select.innerHTML = `<option value="" disabled>Choose a program</option>${groups}${existingProgram}`;
  select.value = selectedProgram;
}

function showStudentPortal() {
  clearStaffViews();
  const student = students.find(item => item.id === currentUser.studentId);
  document.querySelectorAll(".page-view").forEach(section => section.classList.remove("active"));
  const portal = document.getElementById("studentPortal");
  portal.classList.remove("hidden");
  document.getElementById("studentWelcome").textContent = student ? `Welcome, ${student.name}` : "Student record unavailable";
  document.getElementById("myGrade").textContent = student && Number.isFinite(student.grade) ? student.grade.toFixed(1) : "—";
  document.getElementById("myNumericalGrade").textContent = numericalGrade(student && student.grade) || "—";
  document.getElementById("myAttendance").textContent = student && Number.isFinite(student.attendance) ? student.attendance.toFixed(0) : "—";
  document.getElementById("myMissing").textContent = student && Number.isFinite(student.missing) ? student.missing : "—";
  document.getElementById("myYear").textContent = student ? student.year : "—";
  document.getElementById("myStudentId").textContent = student ? student.id : "—";
  document.getElementById("mySection").textContent = student && student.section ? student.section : "—";
  document.getElementById("myProgram").textContent = student ? student.program : "—";
  const studentStanding = student ? standing(student) : "unrecorded";
  document.getElementById("myStanding").innerHTML = badge(studentStanding);
  document.getElementById("myStandingNote").textContent = standingDescription(studentStanding);
  renderStudentRecommendations(student);
  renderStudentSubjectGrades(student);
  renderStudentGradeScores(student);
  document.getElementById("crumbCurrent").textContent = "My record";
  document.getElementById("appShell").classList.add("student-session");
}

function clearStaffViews() {
  [
    "metricStudents", "metricRisk", "metricGrade", "metricAttendance", "chartAverage",
    "riskHighCount", "riskModerateCount", "riskLowCount"
  ].forEach(id => { document.getElementById(id).textContent = "—"; });
  [
    "dashboardRiskList", "dashboardStudentRows", "studentRows", "riskRows",
    "gradeChartYAxis", "gradeDistributionChart", "accountRows"
  ].forEach(id => { document.getElementById(id).replaceChildren(); });
  document.getElementById("accountResultCount").textContent = "";
  document.getElementById("studentNavCount").textContent = "0";
}

function activateSession(account) {
  currentUser = account;
  const identity = accountIdentifier(account);
  document.getElementById("authShell").classList.add("hidden");
  document.getElementById("appShell").classList.remove("hidden");
  document.getElementById("profileIdentity").textContent = identity;
  document.getElementById("profileRole").textContent = `${account.role.charAt(0).toUpperCase()}${account.role.slice(1)}`;
  const initials = account.role === "student"
    ? account.studentId.slice(-2).toUpperCase()
    : account.email.split("@")[0].slice(0, 2).toUpperCase();
  document.getElementById("profileAvatar").textContent = initials;
  document.getElementById("topAvatar").textContent = initials;
  document.getElementById("appShell").classList.toggle("student-session", account.role === "student");
  const canManageStudents = isStaffRole(account.role);
  document.getElementById("overviewAddButton").classList.toggle("hidden", !canManageStudents);
  document.getElementById("studentsAddButton").classList.toggle("hidden", !canManageStudents);
  document.getElementById("staffCreatePanel").classList.toggle("hidden", account.role !== "administrator");
  document.getElementById("studentPortal").classList.add("hidden");
  document.getElementById("accountsNavLink").classList.toggle("hidden", !isStaffRole(account.role));
  if (account.role === "student") {
    showStudentPortal();
  } else {
    render();
    navigate("overview");
  }
}

async function signOut() {
  try {
    await apiRequest("logout", { method: "POST", body: {} });
  } catch (error) {
    console.error("Could not sign out from the server:", error);
    showToast(error.message || "Could not sign out. Try again.");
    return;
  }
  currentUser = null;
  clearStaffViews();
  document.getElementById("appShell").classList.add("hidden");
  document.getElementById("appShell").classList.remove("student-session");
  document.getElementById("authShell").classList.remove("hidden");
  document.getElementById("authForm").reset();
  updateLoginIdentifier();
  setAuthPasswordVisibility(false);
  document.getElementById("authError").classList.add("hidden");
}

function riskScore(student) {
  if (!hasCompleteMetrics(student)) return null;
  const score = ((100 - student.grade) * 0.55) + ((100 - student.attendance) * 0.3) + (student.missing * 6);
  return Math.max(0, Math.min(100, Math.round(score)));
}

function hasCompleteMetrics(student) {
  return Number.isFinite(student.grade) && Number.isFinite(student.attendance) &&
    Number.isFinite(student.missing);
}

function standing(student) {
  if (!hasCompleteMetrics(student)) return "unrecorded";
  const score = riskScore(student);
  if (score >= 35 || student.grade < 65 || student.attendance < 70) return "high";
  if (score >= 18 || student.grade < 75 || student.attendance < 82) return "moderate";
  return "low";
}

function standingLabel(value) {
  return value === "high" ? "Needs attention" : value === "moderate" ? "Watch" :
    value === "low" ? "On track" : "Not recorded";
}

function standingDescription(value) {
  if (value === "high") return "A check-in may help you get back on track.";
  if (value === "moderate") return "Keep monitoring your progress.";
  if (value === "low") return "Keep up your current progress.";
  return "Standing needs grade, attendance, and missing-work data.";
}

function studentRecommendations(student) {
  if (!student) return ["Your academic record is unavailable. Contact your faculty or administrator."];

  const recommendations = [];
  const currentStanding = standing(student);
  if (currentStanding === "unrecorded") {
    recommendations.push("Your standing is not recorded yet. Ask your faculty to update your grade, attendance, and missing-work information.");
  }

  if (Number.isFinite(student.grade)) {
    const components = student.gradeComponents || {};
    const componentScores = [
      { label: "Exam", value: scorePercentage(components.exam) },
      { label: "Performance", value: components.performance },
      { label: "Activities", value: entriesPercentage(Array.isArray(components.activities) ? components.activities : []) },
      { label: "Quiz", value: entriesPercentage(Array.isArray(components.quiz) ? components.quiz : []) },
      { label: "Attendance", value: Number.isFinite(components.attendance) ? components.attendance : student.attendance }
    ].filter(component => Number.isFinite(component.value));
    const weakestComponent = componentScores.reduce((weakest, component) =>
      !weakest || component.value < weakest.value ? component : weakest, null);

    if (weakestComponent && weakestComponent.value < 80) {
      recommendations.push(`Your lowest recorded component is ${weakestComponent.label} (${weakestComponent.value.toFixed(1)}%). Review feedback and practice in this area.`);
    } else if (student.grade < 75) {
      recommendations.push("Your percentage grade is below 75. Choose one challenging topic, review it in focused sessions, then practice with sample questions.");
    } else if (student.grade < 85) {
      recommendations.push("To raise your grade, review feedback on recent work and focus on the topics where you lost the most points.");
    } else {
      recommendations.push("Your grade is progressing well. Keep your study routine and review key topics before each assessment.");
    }
  }

  if (Number.isFinite(student.missing) && student.missing > 0) {
    recommendations.push(`You have ${student.missing} missing item${student.missing === 1 ? "" : "s"}. Check deadlines with your faculty and complete the highest-priority item first.`);
  }
  if (Number.isFinite(student.attendance) && student.attendance < 80) {
    recommendations.push("Your recorded attendance is below 80%. Attend regularly and check with your faculty about lessons or activities you missed.");
  }
  if (currentStanding === "high" && recommendations.length < 4) {
    recommendations.push("Consider asking your faculty for a check-in and agree on one short-term academic goal.");
  } else if (currentStanding === "moderate" && recommendations.length < 4) {
    recommendations.push("Review your progress weekly and contact your faculty early if your grade does not improve.");
  } else if (currentStanding === "low" && recommendations.length === 0) {
    recommendations.push("Keep up your current study habits and continue practicing before assessments.");
  }

  return recommendations.slice(0, 4);
}

function renderStudentRecommendations(student) {
  const list = document.getElementById("studentRecommendations");
  list.replaceChildren();
  studentRecommendations(student).forEach(recommendation => {
    const item = document.createElement("li");
    item.textContent = recommendation;
    list.appendChild(item);
  });
}

function formatScoreNumber(value) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function formatScoreTotal(component) {
  if (component && component.missing === true) return "Marked missing";
  const percentage = scorePercentage(component);
  if (!Number.isFinite(percentage)) return "Not recorded";
  return `${formatScoreNumber(component.score)} / ${formatScoreNumber(component.total)} points (${percentage.toFixed(1)}%)`;
}

function addStudentScoreSection(container, title, entries) {
  const section = document.createElement("section");
  section.className = "student-score-category";
  const heading = document.createElement("h4");
  heading.textContent = title;
  section.appendChild(heading);
  const list = document.createElement("ul");
  entries.forEach(entry => {
    const item = document.createElement("li");
    item.textContent = entry;
    list.appendChild(item);
  });
  section.appendChild(list);
  container.appendChild(section);
}

function renderStudentGradeScores(student) {
  const container = document.getElementById("studentGradeScores");
  container.replaceChildren();
  if (!student) {
    const message = document.createElement("p");
    message.textContent = "No grade component scores have been recorded yet.";
    container.appendChild(message);
    return;
  }

  const subjectRecords = [{
    subject: student.subject || "Primary subject (not specified)",
    grade: student.primaryGrade,
    gradeComponents: student.gradeComponents,
    attendance: student.attendance
  }, ...(Array.isArray(student.subjectGrades) ? student.subjectGrades : [])];
  const recordsWithDetails = subjectRecords.filter(record =>
    record.subject || record.gradeComponents || Number.isFinite(record.grade)
  );
  if (!recordsWithDetails.length || recordsWithDetails.every(record => !record.gradeComponents)) {
    const message = document.createElement("p");
    message.textContent = "No grade component scores have been recorded yet.";
    container.appendChild(message);
    return;
  }

  recordsWithDetails.forEach(record => {
    const subjectHeading = document.createElement("h4");
    subjectHeading.className = "student-score-subject-heading";
    subjectHeading.textContent = record.subject || "Subject";
    container.appendChild(subjectHeading);
    if (!record.gradeComponents) {
      addStudentScoreSection(container, "Grade breakdown", ["Component scores not recorded."]);
      return;
    }

    const components = normalizeGradeComponents(record.gradeComponents);
    const weightedGrade = computeWeightedGrade(components);
    addStudentScoreSection(container, "Exam (25%)", [`Exam: ${formatScoreTotal(components.exam)}`]);
    addStudentScoreSection(container, "Performance (25%)", [
      `Performance: ${Number.isFinite(components.performance) ? `${components.performance.toFixed(1)}%` : "Not recorded"}`
    ]);

    const addMultiScoreSection = (category, title) => {
      const entries = Array.isArray(components[category]) ? components[category] : [];
      const lines = entries.length
        ? entries.map((entry, index) => `${category === "activities" ? "Activity" : "Quiz"} ${index + 1}: ${formatScoreTotal(entry)}`)
        : [`No ${category === "activities" ? "activity" : "quiz"} scores recorded.`];
      const percentage = entriesPercentage(entries);
      if (Number.isFinite(percentage)) {
        const score = entries.reduce((sum, entry) => sum + entry.score, 0);
        const total = entries.reduce((sum, entry) => sum + entry.total, 0);
        lines.push(`Category total: ${formatScoreNumber(score)} / ${formatScoreNumber(total)} points (${percentage.toFixed(1)}%)`);
      }
      addStudentScoreSection(container, title, lines);
    };
    addMultiScoreSection("activities", "Activities (15%)");
    addMultiScoreSection("quiz", "Quizzes (20%)");

    const attendance = Number.isFinite(components.attendance) ? components.attendance : record.attendance;
    addStudentScoreSection(container, "Attendance (15%)", [
      `Attendance: ${Number.isFinite(attendance) ? `${attendance.toFixed(1)}%` : "Not recorded"}`
    ]);
    addStudentScoreSection(container, "Weighted subject grade", [
      Number.isFinite(weightedGrade) ? `${weightedGrade.toFixed(1)}% · Numerical grade ${numericalGrade(weightedGrade)}` : "Complete all components to calculate."
    ]);
  });
}

function renderStudentSubjectGrades(student) {
  const container = document.getElementById("studentSubjectGrades");
  container.replaceChildren();
  if (!student) return;

  const rows = [];
  const primaryGrade = Number.isFinite(student.primaryGrade) ? student.primaryGrade : student.grade;
  if (student.subject || Number.isFinite(primaryGrade)) {
    rows.push({
      subject: student.subject || "Primary subject (not specified)",
      grade: Number.isFinite(primaryGrade) ? primaryGrade : null
    });
  }
  (Array.isArray(student.subjectGrades) ? student.subjectGrades : []).forEach(entry => {
    rows.push({ subject: entry.subject, grade: entry.grade });
  });

  if (!rows.length) {
    const message = document.createElement("p");
    message.textContent = "No subject grades have been recorded yet.";
    container.appendChild(message);
    return;
  }

  const table = document.createElement("table");
  table.className = "student-subject-grades-table";
  table.innerHTML = "<thead><tr><th>Subject / course</th><th>Grade</th><th>Numerical grade</th></tr></thead>";
  const body = document.createElement("tbody");
  rows.forEach(entry => {
    const row = document.createElement("tr");
    [entry.subject, Number.isFinite(entry.grade) ? `${entry.grade.toFixed(1)}%` : "Not recorded",
      numericalGrade(entry.grade) || "—"].forEach(value => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });
    body.appendChild(row);
  });
  table.appendChild(body);
  container.appendChild(table);
}

function getStudentSubjectRecords(student) {
  const primaryGrade = Number.isFinite(student.primaryGrade) ? student.primaryGrade : student.grade;
  return [{
    subject: student.subject || "Primary subject (not specified)",
    grade: Number.isFinite(primaryGrade) ? primaryGrade : null,
    gradeComponents: student.gradeComponents
      ? normalizeGradeComponents(student.gradeComponents)
      : null
  }, ...(Array.isArray(student.subjectGrades) ? student.subjectGrades.map(entry => ({
    subject: entry.subject,
    grade: Number.isFinite(entry.grade) ? entry.grade : null,
    gradeComponents: entry.gradeComponents ? normalizeGradeComponents(entry.gradeComponents) : null
  })) : [])];
}

function missingItemsForSubject(components, subject) {
  if (!components) return [];
  const normalized = normalizeGradeComponents(components);
  const items = [];
  if (normalized.exam && normalized.exam.missing === true) items.push(`${subject} — Exam`);
  if (Array.isArray(normalized.activities)) {
    normalized.activities.forEach((entry, index) => {
      if (entry.missing === true) items.push(`${subject} — Activity ${index + 1}`);
    });
  }
  if (Array.isArray(normalized.quiz)) {
    normalized.quiz.forEach((entry, index) => {
      if (entry.missing === true) items.push(`${subject} — Quiz ${index + 1}`);
    });
  }
  return items;
}

function studentMissingItems(student) {
  if (!student) return [];
  return getStudentSubjectRecords(student).flatMap(record =>
    missingItemsForSubject(record.gradeComponents, record.subject)
  );
}

function renderStudentMissingWorkDetails(student) {
  const list = document.getElementById("studentMissingItems");
  list.replaceChildren();
  document.getElementById("studentMissingSubject").textContent = "Missing work across recorded subjects.";
  const items = studentMissingItems(student);
  const missingCount = studentMissingWorkCount(student, student && student.missing);
  const appendItem = text => {
    const item = document.createElement("li");
    item.textContent = text;
    list.appendChild(item);
  };

  items.forEach(item => appendItem(item));
  if (!student) {
    appendItem("Your student record is unavailable.");
  } else if (items.length === 0 && Number.isFinite(missingCount) && missingCount > 0) {
    appendItem(`${missingCount} missing item${missingCount === 1 ? "" : "s"} recorded, but specific items have not been identified. Ask your faculty for details.`);
  } else if (items.length === 0 && Number.isFinite(missingCount)) {
    appendItem("No items are currently marked missing.");
  } else if (items.length === 0) {
    appendItem("Missing-work information has not been recorded yet.");
  } else if (Number.isFinite(missingCount) && missingCount > items.length) {
    const additional = missingCount - items.length;
    appendItem(`${additional} additional missing item${additional === 1 ? "" : "s"} do not have an exam, quiz, or activity label. Ask your faculty for details.`);
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase();
}

function avatarClass(index) {
  return avatarColors[index % avatarColors.length];
}

function average(items, key) {
  const recorded = items.map(item => item[key]).filter(Number.isFinite);
  return recorded.length ? recorded.reduce((total, value) => total + value, 0) / recorded.length : null;
}

function badge(value) {
  return `<span class="risk-badge badge-${value}">${standingLabel(value)}</span>`;
}

function studentCell(student, index) {
  return `<div class="student-cell"><span class="avatar table-avatar ${avatarClass(index)}">${escapeHtml(initials(student.name))}</span><span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.id)}</small></span></div>`;
}

function studentActionsCell(student) {
  if (!currentUser) return "";
  const canEdit = isStaffRole(currentUser.role);
  const canDelete = isStaffRole(currentUser.role);
  return `<span class="student-actions">${canEdit ? `<button class="row-action" data-edit="${escapeHtml(student.id)}" aria-label="Edit ${escapeHtml(student.name)}">Edit</button>` : ""}${canDelete ? `<button class="row-action row-delete" data-delete="${escapeHtml(student.id)}" aria-label="Delete ${escapeHtml(student.name)}">Delete</button>` : ""}</span>`;
}

function attendanceCell(value) {
  if (!Number.isFinite(value)) return '<span class="attendance-number">—</span>';
  const colorClass = value < 80 ? "progress-low" : "";
  return `<span class="attendance-number">${value.toFixed(0)}%</span><span class="mini-progress"><i class="${colorClass}" style="width:${value}%"></i></span>`;
}

function gradeCell(value) {
  return Number.isFinite(value) ? value.toFixed(1) : "—";
}

function numericalGrade(percentage) {
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) return null;
  const roundedPercentage = Math.round(percentage);
  if (roundedPercentage >= 97) return "1.00";
  if (roundedPercentage >= 94) return "1.25";
  if (roundedPercentage >= 91) return "1.50";
  if (roundedPercentage >= 88) return "1.75";
  if (roundedPercentage >= 85) return "2.00";
  if (roundedPercentage >= 82) return "2.25";
  if (roundedPercentage >= 79) return "2.50";
  if (roundedPercentage >= 76) return "2.75";
  if (roundedPercentage >= 75) return "3.00";
  return "5.00";
}

function numericalGradeCell(value) {
  return numericalGrade(value) || "—";
}

function missingWorkCell(value) {
  return Number.isFinite(value) ? value : "—";
}

function standingCell(value) {
  return `<span class="standing-cell"><i class="standing-dot dot-${value}"></i>${standingLabel(value)}</span>`;
}

function renderDashboard() {
  const highRisk = students.filter(student => standing(student) === "high").length;
  const gradeAverage = average(students, "grade");
  const attendanceAverage = average(students, "attendance");
  const gradeRanges = [
    { label: "<60", matches: grade => grade < 60 },
    { label: "60–69", matches: grade => grade >= 60 && grade < 70 },
    { label: "70–79", matches: grade => grade >= 70 && grade < 80 },
    { label: "80–89", matches: grade => grade >= 80 && grade < 90 },
    { label: "90–100", matches: grade => grade >= 90 }
  ];
  const recordedGrades = students.filter(student => Number.isFinite(student.grade));
  const gradeCounts = gradeRanges.map(range => recordedGrades.filter(student => range.matches(student.grade)).length);
  const chartMax = Math.max(4, Math.ceil(Math.max(...gradeCounts) / 4) * 4);
  const chartSteps = [chartMax, Math.ceil(chartMax * 0.75), Math.ceil(chartMax * 0.5), Math.ceil(chartMax * 0.25), 0];

  document.getElementById("metricStudents").textContent = students.length;
  document.getElementById("metricRisk").textContent = highRisk;
  document.getElementById("metricRiskNote").textContent = highRisk === 1 ? "Student may need attention" : "Students may need attention";
  document.getElementById("metricGrade").textContent = gradeAverage === null ? "—" : gradeAverage.toFixed(1);
  document.getElementById("metricAttendance").textContent = attendanceAverage === null ? "—" : attendanceAverage.toFixed(0);
  document.getElementById("chartAverage").textContent = gradeAverage === null ? "—" : `${gradeAverage.toFixed(1)}%`;
  document.getElementById("studentNavCount").textContent = students.length;
  document.getElementById("gradeChartYAxis").innerHTML = chartSteps.map(step => `<span>${step}</span>`).join("");
  document.getElementById("gradeDistributionChart").innerHTML = gradeRanges.map((range, index) => {
    const height = gradeCounts[index] ? Math.max(4, gradeCounts[index] / chartMax * 100) : 0;
    return `<div class="grade-bin"><span class="grade-bin-count">${gradeCounts[index]}</span><div class="grade-bin-track"><div class="grade-bin-bar" style="height:${height}%"></div></div><span class="grade-bin-label">${range.label}</span></div>`;
  }).join("");

  const riskList = students.filter(student => hasCompleteMetrics(student) && standing(student) !== "low")
    .sort((a, b) => riskScore(b) - riskScore(a)).slice(0, 3);
  document.getElementById("dashboardRiskList").innerHTML = riskList.length
    ? riskList.map((student, index) => {
      const state = standing(student);
      return `<div class="risk-person"><span class="person-initials ${index === 0 ? "" : index === 1 ? "initials-amber" : "initials-green"}">${escapeHtml(initials(student.name))}</span><span class="risk-person-copy"><strong>${escapeHtml(student.name)}</strong><span>${escapeHtml(student.program)}</span></span>${badge(state)}</div>`;
    }).join("")
    : `<div class="empty-state">No students need an attention check based on the current heuristic.</div>`;

  const rows = [...students].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 5);
  document.getElementById("dashboardStudentRows").innerHTML = rows.map((student, index) =>
    `<tr><td>${studentCell(student, index)}</td><td>${escapeHtml(student.program)}</td><td>${escapeHtml(student.section || "—")}</td><td>${escapeHtml(student.year)}</td><td class="grade-cell">${gradeCell(student.grade)}</td><td class="numerical-grade-cell">${numericalGradeCell(student.grade)}</td><td class="attendance-cell">${attendanceCell(student.attendance)}</td><td>${badge(standing(student))}</td><td>${studentActionsCell(student)}</td></tr>`
  ).join("");
  document.getElementById("dashboardEmpty").classList.toggle("hidden", students.length > 0);
}

function renderDirectory() {
  const query = document.getElementById("studentSearch").value.trim().toLowerCase();
  const program = document.getElementById("programFilter").value;
  const state = document.getElementById("standingFilter").value;
  const results = [...students].filter(student => {
    const matchesText = !query || `${student.name} ${student.id} ${student.program} ${student.section}`.toLowerCase().includes(query);
    return matchesText && (!program || student.program === program) && (!state || standing(student) === state);
  }).sort((a, b) => a.name.localeCompare(b.name));

  document.getElementById("studentResultCount").textContent = `${results.length} ${results.length === 1 ? "student" : "students"}`;
  document.getElementById("studentRows").innerHTML = results.map((student, index) =>
    `<tr><td>${studentCell(student, index)}</td><td>${escapeHtml(student.program)}</td><td>${escapeHtml(student.section || "—")}</td><td>${escapeHtml(student.year)}</td><td class="grade-cell">${gradeCell(student.grade)}</td><td class="numerical-grade-cell">${numericalGradeCell(student.grade)}</td><td class="attendance-cell">${attendanceCell(student.attendance)}</td><td>${missingWorkCell(student.missing)}</td><td>${standingCell(standing(student))}</td><td>${studentActionsCell(student)}</td></tr>`
  ).join("");
  document.getElementById("studentEmpty").classList.toggle("hidden", results.length > 0);
}

function renderRisk() {
  const selected = document.getElementById("riskFilter").value;
  const counts = { high: 0, moderate: 0, low: 0 };
  const recorded = students.filter(hasCompleteMetrics);
  recorded.forEach(student => { counts[standing(student)] += 1; });
  document.getElementById("riskHighCount").textContent = counts.high;
  document.getElementById("riskModerateCount").textContent = counts.moderate;
  document.getElementById("riskLowCount").textContent = counts.low;

  const results = [...recorded].filter(student => !selected || standing(student) === selected)
    .sort((a, b) => riskScore(b) - riskScore(a));
  document.getElementById("riskRows").innerHTML = results.map((student, index) => {
    const state = standing(student);
    return `<tr><td>${studentCell(student, index)}</td><td>${escapeHtml(student.program)}</td><td>${escapeHtml(student.section || "—")}</td><td class="grade-cell">${gradeCell(student.grade)}</td><td class="numerical-grade-cell">${numericalGradeCell(student.grade)}</td><td class="attendance-cell">${attendanceCell(student.attendance)}</td><td>${missingWorkCell(student.missing)}</td><td><span class="risk-score"><i class="score-${state}" style="width:${riskScore(student)}%"></i></span>${riskScore(student)}</td><td>${badge(state)}</td></tr>`;
  }).join("");
  document.getElementById("riskEmpty").classList.toggle("hidden", results.length > 0);
}

function updateProgramFilter() {
  const filter = document.getElementById("programFilter");
  const currentValue = filter.value;
  const programs = [...new Set(students.map(student => student.program))].sort();
  filter.innerHTML = `<option value="">All programs</option>${programs.map(program => `<option value="${escapeHtml(program)}">${escapeHtml(program)}</option>`).join("")}`;
  if (programs.includes(currentValue)) filter.value = currentValue;
}

function render() {
  updateProgramFilter();
  renderDashboard();
  renderDirectory();
  renderRisk();
  renderAccounts();
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function navigate(page) {
  if (!currentUser || currentUser.role === "student") {
    if (currentUser && currentUser.role === "student") showStudentPortal();
    return;
  }
  const validPages = ["overview", "students", "risk", "reports", "accounts"];
  if (!validPages.includes(page)) return;
  if (page === "accounts" && !isStaffRole(currentUser.role)) {
    showToast("Only administrators and faculty can manage user accounts.");
    return;
  }
  document.querySelectorAll(".page-view").forEach(section => section.classList.toggle("active", section.id === `page-${page}`));
  document.querySelectorAll(".nav-link").forEach(link => link.classList.toggle("active", link.dataset.page === page));
  const labels = { overview: "Overview", students: "Students", risk: "At-risk insights", reports: "Reports", accounts: "Accounts" };
  document.getElementById("crumbCurrent").textContent = labels[page];
  document.getElementById("sidebar").classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function exportCsv(filename, rows) {
  if (!rows.length) {
    showToast("There are no student records to export.");
    return;
  }
  const content = rows.map(row => row.map(value => `"${String(value == null ? "" : value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
  showToast(`${filename} downloaded.`);
}

function exportStudents() {
  const rows = [
    [
      "Student ID", "Student name", "Program", "Section", "Year level", "Subject / course",
      "Subject grade (%)", "Subject numerical grade", "Overall average grade (%)",
      "Overall numerical grade", "Exam score / total", "Performance (%)",
      "Activity scores", "Activities category (%)", "Quiz scores", "Quiz category (%)",
      "Subject attendance (%)", "Subject missing work", "Student missing-work total",
      "Student average attendance (%)", "Heuristic standing"
    ],
    ...[...students].sort((a, b) => a.name.localeCompare(b.name)).flatMap(student =>
      getStudentSubjectRecords(student).map(record => {
        const components = record.gradeComponents;
        const activities = components && Array.isArray(components.activities) ? components.activities : [];
        const quizzes = components && Array.isArray(components.quiz) ? components.quiz : [];
        const missingItems = components
          ? missingItemsForSubject(components, record.subject)
          : [];
        return [
          student.id,
          student.name,
          student.program,
          student.section || "",
          student.year,
          record.subject,
          Number.isFinite(record.grade) ? record.grade : "Not recorded",
          numericalGrade(record.grade) || "Not recorded",
          Number.isFinite(student.grade) ? student.grade : "Not recorded",
          numericalGrade(student.grade) || "Not recorded",
          components ? formatScoreTotal(components.exam) : "Not recorded",
          components && Number.isFinite(components.performance) ? `${components.performance.toFixed(1)}%` : "Not recorded",
          components ? reportEntryScores(activities, "Activity") : "Not recorded",
          reportCategoryPercentage(activities),
          components ? reportEntryScores(quizzes, "Quiz") : "Not recorded",
          reportCategoryPercentage(quizzes),
          components && Number.isFinite(components.attendance) ? `${components.attendance.toFixed(1)}%` : "Not recorded",
          components ? missingItems.join("; ") || "None recorded" : "Not recorded",
          Number.isFinite(student.missing) ? student.missing : "Not recorded",
          Number.isFinite(student.attendance) ? `${student.attendance.toFixed(1)}%` : "Not recorded",
          standingLabel(standing(student))
        ];
      })
    )
  ];
  exportCsv("plmun-student-academic-details.csv", rows);
}

function reportEntryScores(entries, label) {
  return entries.length
    ? entries.map((entry, index) => `${label} ${index + 1}: ${formatScoreTotal(entry)}`).join("; ")
    : "Not recorded";
}

function reportCategoryPercentage(entries) {
  const percentage = entriesPercentage(entries);
  return Number.isFinite(percentage) ? `${percentage.toFixed(1)}%` : "Not recorded";
}

function formatSubjectGradeSummary(student) {
  return getStudentSubjectRecords(student).map(record =>
    `${record.subject}: ${Number.isFinite(record.grade) ? `${record.grade.toFixed(1)}%` : "Not recorded"}`
  ).join("; ");
}

function exportAttendance() {
  const rows = [
    ["Student ID", "Student name", "Program", "Section", "Subject / course", "Subject attendance (%)", "Student average attendance (%)"],
    ...[...students].sort((a, b) => a.name.localeCompare(b.name)).flatMap(student =>
      getStudentSubjectRecords(student).map(record => [
        student.id,
        student.name,
        student.program,
        student.section || "",
        record.subject,
        record.gradeComponents && Number.isFinite(record.gradeComponents.attendance)
          ? `${record.gradeComponents.attendance.toFixed(1)}%`
          : "Not recorded",
        Number.isFinite(student.attendance) ? `${student.attendance.toFixed(1)}%` : "Not recorded"
      ])
    )
  ];
  exportCsv("plmun-attendance-by-subject.csv", rows);
}

function exportRisk() {
  const recorded = students.filter(hasCompleteMetrics);
  if (!recorded.length) {
    showToast("No students have complete metrics for a support review yet.");
    return;
  }
  exportCsv("plmun-support-review.csv", [
    ["Student ID", "Student name", "Program", "Section", "Overall average grade (%)", "Numerical grade", "Subject grades", "Student average attendance (%)", "Missing work", "Heuristic indicator (0-100)", "Heuristic standing"],
    ...recorded.map(student => [
      student.id, student.name, student.program, student.section || "",
      student.grade, numericalGrade(student.grade) || "", formatSubjectGradeSummary(student),
      student.attendance, student.missing, riskScore(student), standingLabel(standing(student))
    ])
  ]);
}

function updateGradeEntryLabels(category, fields) {
  const container = fields.querySelector(`[data-grade-entry-list="${category}"]`);
  const singular = category === "activities" ? "Activity" : "Quiz";
  container.querySelectorAll(".grade-entry-row").forEach((row, index) => {
    const label = `${singular} ${index + 1}`;
    row.querySelector("[data-entry-title]").textContent = label;
    row.querySelector('[data-entry-field="score"]').setAttribute("aria-label", `${label} score`);
    row.querySelector('[data-entry-field="total"]').setAttribute("aria-label", `${label} total possible`);
    row.querySelector('[data-entry-field="missing"]').setAttribute("aria-label", `Mark ${label.toLowerCase()} as missing`);
    row.querySelector("[data-remove-grade-entry]").setAttribute("aria-label", `Remove ${label.toLowerCase()}`);
    row.querySelector('[data-entry-field="score"]').name = `gradeComponent-${category}-${index + 1}-score`;
    row.querySelector('[data-entry-field="total"]').name = `gradeComponent-${category}-${index + 1}-total`;
    row.querySelector('[data-entry-field="missing"]').name = `gradeComponent-${category}-${index + 1}-missing`;
  });
}

function addGradeEntry(category, values, fields) {
  const row = document.getElementById("gradeEntryTemplate").content.firstElementChild.cloneNode(true);
  const scoreInput = row.querySelector('[data-entry-field="score"]');
  const totalInput = row.querySelector('[data-entry-field="total"]');
  const missingInput = row.querySelector('[data-entry-field="missing"]');
  scoreInput.value = Number.isFinite(values && values.score) ? String(values.score) : "";
  totalInput.value = Number.isFinite(values && values.total) ? String(values.total) : "";
  missingInput.checked = Boolean(values && values.missing === true);
  fields.querySelector(`[data-grade-entry-list="${category}"]`).appendChild(row);
  updateGradeEntryLabels(category, fields);
}

function renderGradeEntries(category, entries, fields) {
  const container = fields.querySelector(`[data-grade-entry-list="${category}"]`);
  container.replaceChildren();
  entries.forEach(entry => addGradeEntry(category, entry, fields));
}

function blankGradeComponents() {
  return {
    exam: { score: null, total: null, missing: false },
    performance: null,
    activities: [],
    quiz: [],
    attendance: null
  };
}

function populateGradeComponents(fields, components, attendanceFallback = null) {
  const normalized = components ? normalizeGradeComponents(components) : blankGradeComponents();
  const setNumberField = (name, value) => {
    fields.querySelector(`[data-component-field="${name}"]`).value =
      Number.isFinite(value) ? String(value) : "";
  };
  setNumberField("exam-score", normalized.exam.score);
  setNumberField("exam-total", normalized.exam.total);
  fields.querySelector('[data-component-field="exam-missing"]').checked = normalized.exam.missing === true;
  setNumberField("performance", normalized.performance);
  setNumberField(
    "attendance",
    Number.isFinite(normalized.attendance) ? normalized.attendance : attendanceFallback
  );
  renderGradeEntries("activities", normalized.activities, fields);
  renderGradeEntries("quiz", normalized.quiz, fields);
}

function renderGradeComponents(container, components, attendanceFallback = null) {
  container.replaceChildren();
  const fields = document.getElementById("gradeComponentsTemplate").content.firstElementChild.cloneNode(true);
  container.appendChild(fields);
  populateGradeComponents(fields, components, attendanceFallback);
}

function addSubjectGradeEntry(entry = null) {
  const row = document.getElementById("subjectGradeTemplate").content.firstElementChild.cloneNode(true);
  row.querySelector('[data-subject-grade-field="subject"]').value = entry ? entry.subject : "";
  if (entry && Number.isFinite(entry.grade)) row.dataset.existingGrade = String(entry.grade);
  renderGradeComponents(
    row.querySelector("[data-subject-grade-components]"),
    entry && entry.gradeComponents ? entry.gradeComponents : null
  );
  document.getElementById("additionalSubjectGrades").appendChild(row);
}

function renderSubjectGradeEntries(entries) {
  const container = document.getElementById("additionalSubjectGrades");
  container.replaceChildren();
  entries.forEach(addSubjectGradeEntry);
}

function openDialog(studentId) {
  const canManage = currentUser && isStaffRole(currentUser.role);
  if (!canManage) {
    showToast("Only administrators and faculty can manage student records.");
    return;
  }
  const existing = studentId ? students.find(student => student.id === studentId) : null;
  if (studentId && !existing) {
    showToast("That student record could not be found.");
    return;
  }
  editingStudentId = existing ? existing.id : null;
  const isEditing = Boolean(existing);
  const canCreateAccount = isStaffRole(currentUser.role) && !isEditing;
  document.getElementById("formError").classList.add("hidden");
  const form = document.getElementById("studentForm");
  form.reset();
  const passwordInput = form.elements.namedItem("password");
  passwordInput.type = "password";
  const passwordToggle = document.getElementById("studentPasswordToggle");
  passwordToggle.textContent = "Show";
  passwordToggle.setAttribute("aria-label", "Show temporary password");
  passwordToggle.setAttribute("aria-pressed", "false");
  populateProgramOptions(existing ? existing.program : "");
  document.getElementById("studentDialogTitle").textContent = isEditing ? "Edit student" : "Add a student";
  document.getElementById("studentDialogCopy").textContent = canCreateAccount
    ? "Create the student record and sign-in. Enter the weighted grade components later from Edit student."
    : isEditing
      ? "Enter each score and total. Mark an exam, quiz, or activity as missing when it was not submitted, and leave its score and total blank. Missing work earns 50% of that item’s score."
      : "Add an academic record. Grade components can be entered later; student sign-in can be created by an administrator or faculty member.";
  document.getElementById("studentFormSubmit").textContent = isEditing ? "Save changes" : "Add student";
  const accountFieldIds = ["studentAccountSection", "studentPasswordField"];
  accountFieldIds.forEach(id => document.getElementById(id).classList.toggle("hidden", !canCreateAccount));
  document.getElementById("gradeComputationSection").classList.toggle("hidden", !isEditing);
  ["password"].forEach(name => {
    const input = form.elements.namedItem(name);
    input.disabled = !canCreateAccount;
    input.required = canCreateAccount;
  });
  const sectionInput = form.elements.namedItem("section");
  sectionInput.required = !isEditing;
  const idInput = form.elements.namedItem("id");
  idInput.readOnly = isEditing;
  if (existing) {
    form.elements.namedItem("name").value = existing.name;
    idInput.value = existing.id;
    sectionInput.value = existing.section || "";
    form.elements.namedItem("program").value = existing.program;
    form.elements.namedItem("subject").value = existing.subject || "";
    form.elements.namedItem("year").value = existing.year;
  }
  const storedComponents = existing && existing.gradeComponents
    ? normalizeGradeComponents(existing.gradeComponents)
    : null;
  renderGradeComponents(
    document.getElementById("primaryGradeComponents"),
    storedComponents,
    existing ? existing.attendance : null
  );
  renderSubjectGradeEntries(existing && Array.isArray(existing.subjectGrades) ? existing.subjectGrades : []);
  updateGradePreview(existing ? existing.primaryGrade : null);
  document.getElementById("studentDialog").showModal();
  document.querySelector('#studentForm [name="name"]').focus();
}

document.querySelectorAll(".nav-link").forEach(button => button.addEventListener("click", () => navigate(button.dataset.page)));
document.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => navigate(button.dataset.go)));
document.getElementById("overviewAddButton").addEventListener("click", () => openDialog());
document.getElementById("studentsAddButton").addEventListener("click", () => openDialog());
document.getElementById("studentSearch").addEventListener("input", renderDirectory);
document.getElementById("accountSearch").addEventListener("input", renderAccounts);
document.getElementById("programFilter").addEventListener("change", renderDirectory);
document.getElementById("standingFilter").addEventListener("change", renderDirectory);
document.getElementById("riskFilter").addEventListener("change", renderRisk);
document.getElementById("mobileMenu").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
document.getElementById("notificationButton").addEventListener("click", () => showToast("You’re all caught up."));
document.getElementById("riskExportButton").addEventListener("click", exportRisk);
document.getElementById("studentReportButton").addEventListener("click", exportStudents);
document.getElementById("attendanceReportButton").addEventListener("click", exportAttendance);
document.getElementById("riskReportButton").addEventListener("click", exportRisk);
document.getElementById("closeDialog").addEventListener("click", () => document.getElementById("studentDialog").close());
document.getElementById("cancelDialog").addEventListener("click", () => document.getElementById("studentDialog").close());
const studentMissingWorkDialog = document.getElementById("studentMissingWorkDialog");
document.getElementById("myMissingDetailsButton").addEventListener("click", () => {
  if (!currentUser || currentUser.role !== "student") return;
  const student = students.find(item => item.id === currentUser.studentId);
  renderStudentMissingWorkDetails(student);
  studentMissingWorkDialog.showModal();
});
document.getElementById("closeStudentMissingWorkDialog").addEventListener("click", () => studentMissingWorkDialog.close());
document.getElementById("doneStudentMissingWorkDialog").addEventListener("click", () => studentMissingWorkDialog.close());
document.getElementById("accountRows").addEventListener("click", event => {
  const editButton = event.target.closest("[data-edit-password]");
  if (editButton) {
    openEditPasswordDialog(editButton.dataset.editPassword);
  }
});
const editAccountPasswordDialog = document.getElementById("editAccountPasswordDialog");
const editAccountPasswordForm = document.getElementById("editAccountPasswordForm");
document.getElementById("closeEditAccountPasswordDialog").addEventListener("click", () => editAccountPasswordDialog.close());
document.getElementById("cancelEditAccountPassword").addEventListener("click", () => editAccountPasswordDialog.close());
editAccountPasswordDialog.addEventListener("close", () => {
  editAccountPasswordForm.reset();
  editAccountPasswordForm.elements.namedItem("newPassword").type = "password";
  editAccountPasswordForm.elements.namedItem("confirmPassword").type = "password";
  const toggle = document.getElementById("editAccountPasswordToggle");
  toggle.textContent = "Show";
  toggle.setAttribute("aria-label", "Show new password");
  toggle.setAttribute("aria-pressed", "false");
});
document.getElementById("editAccountPasswordToggle").addEventListener("click", event => {
  const passwordInput = editAccountPasswordForm.elements.namedItem("newPassword");
  const confirmInput = editAccountPasswordForm.elements.namedItem("confirmPassword");
  const visible = passwordInput.type === "password";
  passwordInput.type = visible ? "text" : "password";
  confirmInput.type = visible ? "text" : "password";
  event.currentTarget.textContent = visible ? "Hide" : "Show";
  event.currentTarget.setAttribute("aria-label", visible ? "Hide new password" : "Show new password");
  event.currentTarget.setAttribute("aria-pressed", String(visible));
});
editAccountPasswordForm.addEventListener("submit", async event => {
  event.preventDefault();
  const formData = new FormData(editAccountPasswordForm);
  const studentId = String(formData.get("studentId"));
  const password = String(formData.get("newPassword"));
  const confirmPassword = String(formData.get("confirmPassword"));
  const error = document.getElementById("editAccountPasswordError");
  if (password !== confirmPassword) {
    error.textContent = "The passwords do not match.";
    error.classList.remove("hidden");
    return;
  }
  const submitButton = document.getElementById("saveEditedAccountPassword");
  submitButton.disabled = true;
  try {
    if (await updateStudentPassword(studentId, password)) editAccountPasswordDialog.close();
  } catch (caughtError) {
    console.error("Could not update the student password:", caughtError);
    error.textContent = caughtError.message || "Could not update the student password.";
    error.classList.remove("hidden");
  } finally {
    submitButton.disabled = false;
  }
});
const studentForm = document.getElementById("studentForm");
document.getElementById("studentPasswordToggle").addEventListener("click", event => {
  const input = studentForm.elements.namedItem("password");
  const visible = input.type === "password";
  input.type = visible ? "text" : "password";
  event.currentTarget.textContent = visible ? "Hide" : "Show";
  event.currentTarget.setAttribute("aria-label", visible ? "Hide temporary password" : "Show temporary password");
  event.currentTarget.setAttribute("aria-pressed", String(visible));
});
const refreshGradePreview = () => {
  const existing = editingStudentId ? students.find(student => student.id === editingStudentId) : null;
  updateGradePreview(existing ? existing.primaryGrade : null);
};
studentForm.addEventListener("input", refreshGradePreview);
studentForm.addEventListener("change", refreshGradePreview);
studentForm.addEventListener("click", event => {
  const addSubjectButton = event.target.closest("#addSubjectGrade");
  if (addSubjectButton) {
    addSubjectGradeEntry();
    refreshGradePreview();
    return;
  }
  const removeSubjectButton = event.target.closest("[data-remove-subject-grade]");
  if (removeSubjectButton) {
    removeSubjectButton.closest(".subject-grade-entry").remove();
    refreshGradePreview();
    return;
  }
  const addButton = event.target.closest("[data-add-grade-entry]");
  if (addButton) {
    const fields = addButton.closest("[data-grade-fields]");
    addGradeEntry(addButton.dataset.addGradeEntry, null, fields);
    refreshGradePreview();
    return;
  }
  const removeButton = event.target.closest("[data-remove-grade-entry]");
  if (removeButton) {
    const row = removeButton.closest(".grade-entry-row");
    const fields = removeButton.closest("[data-grade-fields]");
    const category = row.closest('[data-grade-entry-list="activities"]') ? "activities" : "quiz";
    row.remove();
    updateGradeEntryLabels(category, fields);
    refreshGradePreview();
  }
});
document.getElementById("studentForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser || !isStaffRole(currentUser.role)) {
    document.getElementById("studentDialog").close();
    showToast("Only administrators and faculty can manage student records.");
    return;
  }
  const form = new FormData(event.currentTarget);
  const isEditing = Boolean(editingStudentId);
  const existing = isEditing ? students.find(student => student.id === editingStudentId) : null;
  if (isEditing && !existing) {
    showToast("That student record could not be found.");
    document.getElementById("studentDialog").close();
    return;
  }
  const createsStudentAccount = !isEditing && isStaffRole(currentUser.role);
  const password = createsStudentAccount ? String(form.get("password")) : "";
  const gradeComponents = readGradeComponents(getPrimaryGradeFields());
  const computedGrade = computeWeightedGrade(gradeComponents);
  const additionalSubjectGrades = readAdditionalSubjectGrades();
  const primaryGrade = computedGrade !== null
    ? computedGrade
    : existing ? existing.primaryGrade : null;
  const record = {
    id: isEditing ? existing.id : String(form.get("id")).trim(),
    name: String(form.get("name")).trim(),
    program: String(form.get("program")).trim(),
    section: String(form.get("section") || "").trim(),
    subject: String(form.get("subject") || "").trim(),
    year: String(form.get("year")),
    primaryGrade,
    subjectGrades: additionalSubjectGrades,
    grade: averageStudentGrade(primaryGrade, additionalSubjectGrades),
    gradeComponents,
    attendance: averageSubjectAttendance(
      gradeComponents,
      additionalSubjectGrades,
      existing ? existing.attendance : null
    ),
    missing: isEditing || totalStudentMissingWork(gradeComponents, additionalSubjectGrades) > 0
      ? totalStudentMissingWork(gradeComponents, additionalSubjectGrades)
      : null
  };
  const error = document.getElementById("formError");
  if (!isValidOptionalMetric(record.missing, value => Number.isInteger(value) && value >= 0)) {
    error.textContent = "Enter a whole-number missing-work count of 0 or greater.";
    error.classList.remove("hidden");
    return;
  }
  const duplicateId = students.some(student => student.id.toLowerCase() === record.id.toLowerCase() && student.id !== editingStudentId);
  if (duplicateId) {
    error.textContent = "That student ID already exists in this directory.";
    error.classList.remove("hidden");
    return;
  }
  if (!isEditing && !record.section) {
    error.textContent = "Enter the student's section.";
    error.classList.remove("hidden");
    return;
  }
  if (createsStudentAccount && accounts.some(account =>
    account.role === "student" && typeof account.studentId === "string" &&
    account.studentId.trim().toLowerCase() === record.id.toLowerCase()
  )) {
    error.textContent = "An account already exists for that student number.";
    error.classList.remove("hidden");
    return;
  }
  if (!isValidGradeComponents(gradeComponents)) {
    error.textContent = "Use valid scores and totals. Clear both score fields for any item marked missing.";
    error.classList.remove("hidden");
    return;
  }
  if (!hasValidSubjectGrades(record.subject, additionalSubjectGrades)) {
    error.textContent = "Enter a unique name for every additional subject and valid scores and totals for its grade components.";
    error.classList.remove("hidden");
    return;
  }
  const submitButton = event.currentTarget.querySelector('[type="submit"]');
  submitButton.disabled = true;
  const defaultButtonText = isEditing ? "Save changes" : "Add student";
  submitButton.textContent = createsStudentAccount ? "Creating account…" : isEditing ? "Saving changes…" : "Adding student…";
  try {
    const result = await apiRequest("save-student", {
      method: "POST",
      body: { record, isEditing, password }
    });
    students = isEditing
      ? students.map(student => student.id === editingStudentId ? result.student : student)
      : [...students, result.student];
    if (result.createdAccount) accounts = [...accounts, result.createdAccount];
  } catch (saveError) {
    console.error("Could not save student record:", saveError);
    error.textContent = saveError.message || "Could not save the student record.";
    error.classList.remove("hidden");
    submitButton.disabled = false;
    submitButton.textContent = defaultButtonText;
    return;
  }
  render();
  submitButton.disabled = false;
  submitButton.textContent = defaultButtonText;
  document.getElementById("studentDialog").close();
  navigate("students");
  editingStudentId = null;
  showToast(isEditing ? `${record.name} updated.` : `${record.name} added.`);
});

document.addEventListener("click", async event => {
  const editButton = event.target.closest("[data-edit]");
  if (editButton) {
    if (!currentUser || !isStaffRole(currentUser.role)) return;
    openDialog(editButton.dataset.edit);
    return;
  }
  const deleteButton = event.target.closest("[data-delete]");
  if (!deleteButton) return;
  if (!currentUser || !isStaffRole(currentUser.role)) return;
  const student = students.find(item => item.id === deleteButton.dataset.delete);
  if (!student) return;
  if (!window.confirm(`Delete ${student.name}?`)) return;
  try {
    await apiRequest("delete-student", {
      method: "POST",
      body: { studentId: student.id }
    });
  } catch (error) {
    console.error("Could not delete student record:", error);
    showToast(error.message || "Could not delete the student record.");
    return;
  }
  students = students.filter(item => item.id !== student.id);
  accounts = accounts.filter(account => account.studentId !== student.id);
  render();
  showToast("Student record deleted.");
});

document.getElementById("performancePeriod").addEventListener("click", () => showToast("Showing the current semester summary."));

document.getElementById("signOutButton").addEventListener("click", signOut);
document.getElementById("topSignOutButton").addEventListener("click", signOut);

document.getElementById("staffAccountForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const error = document.getElementById("staffAccountError");
  const submitButton = form.querySelector('[type="submit"]');
  error.classList.add("hidden");
  submitButton.disabled = true;
  try {
    const result = await apiRequest("create-faculty", {
      method: "POST",
      body: {
        email: String(data.get("email")).trim(),
        password: String(data.get("password"))
      }
    });
    accounts = [...accounts, result.account];
    form.reset();
    renderAccounts();
    showToast("Faculty account created.");
  } catch (createError) {
    console.error("Could not create faculty account:", createError);
    error.textContent = createError.message || "Could not create the faculty account.";
    error.classList.remove("hidden");
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!serverReady) {
    showAuthError("Connecting to the XAMPP server. Please wait and try again.");
    return;
  }
  const form = new FormData(event.currentTarget);
  const identifier = String(form.get("identifier")).trim();
  const password = String(form.get("password"));
  const selectedLoginRole = String(form.get("role") || "");
  const error = document.getElementById("authError");
  const submitButton = document.getElementById("authSubmit");
  error.classList.add("hidden");
  submitButton.disabled = true;
  submitButton.textContent = "Signing in…";

  try {
    const result = await apiRequest("login", {
      method: "POST",
      body: { role: selectedLoginRole, identifier, password }
    });
    currentUser = result.user;
    students = await loadStudentsFromApi();
    accounts = isStaffRole(currentUser.role) ? await loadAccountsFromApi() : [];
    activateSession(currentUser);
  } catch (authError) {
    console.error("Could not complete server sign-in:", authError);
    if (currentUser) {
      try {
        await apiRequest("logout", { method: "POST", body: {} });
      } catch (logoutError) {
        console.error("Could not clear the incomplete server session:", logoutError);
      }
      currentUser = null;
    }
    showAuthError(authError.message || "Could not sign in. Please try again.");
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = 'Sign in <span aria-hidden="true">→</span>';
  }
});

document.getElementById("loginRole").addEventListener("change", updateLoginIdentifier);
document.getElementById("authPasswordToggle").addEventListener("click", () => {
  setAuthPasswordVisibility(document.getElementById("authPassword").type === "password");
});
updateLoginIdentifier();

async function initialize() {
  const submitButton = document.getElementById("authSubmit");
  submitButton.disabled = true;
  try {
    const session = await apiRequest("bootstrap");
    csrfToken = session.csrfToken;
    if (session.user) {
      currentUser = session.user;
      students = await loadStudentsFromApi();
      accounts = isStaffRole(currentUser.role) ? await loadAccountsFromApi() : [];
      activateSession(currentUser);
    }
    serverReady = true;
    submitButton.disabled = false;
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    window.scrollTo(0, 0);
  } catch (error) {
    console.error("Could not initialize sign-in:", error);
    showAuthError(error.message || "Could not connect to the XAMPP server.");
    currentUser = null;
  }
}

initialize();

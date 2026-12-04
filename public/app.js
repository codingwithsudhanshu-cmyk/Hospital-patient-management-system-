const labels={
 patients:{title:"Patients",fields:[["name","Patient name","text",1],["age","Age","number"],["gender","Gender","select",0,["Male","Female","Other"]],["phone","Phone","tel"],["blood","Blood group","text"],["status","Status","select",0,["OPD","Admitted","Discharged"]]]},
 doctors:{title:"Doctors",fields:[["name","Doctor name","text",1],["specialty","Speciality","text",1],["phone","Phone","tel"],["fee","Consultation fee ₹","number"]]},
 appointments:{title:"Appointments",fields:[["patient","Patient","text",1],["doctor","Doctor","text",1],["date","Date","date",1],["time","Time","time",1],["status","Status","select",0,["Scheduled","Confirmed","Completed","Cancelled"]]]},
 bills:{title:"Billing",fields:[["patient","Patient","text",1],["date","Date","date",1],["amount","Amount ₹","number",1],["paid","Paid ₹","number"]]},
 beds:{title:"Beds & rooms",fields:[["ward","Ward","text",1],["type","Bed type","select",1,["General","Semi-private","Private","ICU"]],["status","Status","select",0,["Available","Occupied","Cleaning","Maintenance"]]]},
 pharmacy:{title:"Pharmacy",fields:[["name","Medicine","text",1],["stock","Stock","number"],["price","Unit price ₹","number"],["expiry","Expiry","date"]]},
 lab:{title:"Laboratory",fields:[["patient","Patient","text",1],["test","Test","text",1],["date","Date","date",1],["status","Status","select",0,["Ordered","Sample collected","Processing","Completed"]]]}
};
let token=localStorage.getItem("cs_token"),currentPage="dashboard",editing=null,cache={},currentRole="admin";
const $=id=>document.getElementById(id);
async function api(url,options={}){const res=await fetch("/api"+url,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{}),...(options.headers||{})}});if (res.status === 401 && url !== "/auth/login") {
  logout();
  throw new Error("Please sign in again");
}if(res.status===204)return null;const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.error||"Request failed");return data}
function showApp(user){
  currentRole = user.role || "admin";
  $("login").hidden = true;
  $("app").hidden = false;
  $("userName").textContent = user.name;
  go("dashboard");
}
function logout(){token=null;localStorage.removeItem("cs_token");$("app").hidden=true;$("login").hidden=false}
$("loginForm").addEventListener("submit",async e=>{e.preventDefault();$("loginError").textContent="";const f=Object.fromEntries(new FormData(e.target));try{const d=await api("/auth/login",{method:"POST",body:JSON.stringify(f)});token=d.token;localStorage.setItem("cs_token",token);showApp(d.user)}catch(err){$("loginError").textContent=err.message}});
$("logout").onclick=logout;
$("sidebar").addEventListener("click",e=>{const b=e.target.closest("button[data-page]");if(b)go(b.dataset.page)});

const menuToggle = $("menuToggle");
const sidebar = $("sidebar");

function closeMobileMenu() {
  document.body.classList.remove("sidebar-open");
  menuToggle.setAttribute("aria-label", "Open navigation");
}

menuToggle.addEventListener("click", () => {
  const isOpen = document.body.classList.toggle("sidebar-open");
  menuToggle.setAttribute(
    "aria-label",
    isOpen ? "Close navigation" : "Open navigation"
  );
});

sidebar.addEventListener("click", e => {
  if (e.target.closest("button[data-page]")) {
    closeMobileMenu();
  }
});

document.addEventListener("click", e => {
  if (
    document.body.classList.contains("sidebar-open") &&
    !sidebar.contains(e.target) &&
    !menuToggle.contains(e.target)
  ) {
    closeMobileMenu();
  }
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeMobileMenu();
});

function go(p){currentPage=p;document.querySelectorAll("#sidebar button").forEach(b=>b.classList.toggle("selected",b.dataset.page===p));render()}
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function pill(s){let cl=/paid|available|completed|confirmed/i.test(s)?"green":/occupied|admitted|processing|collected/i.test(s)?"orange":"";return `<span class="pill ${cl}">${esc(s)}</span>`}
function money(v){return "₹"+Number(v||0).toLocaleString("en-IN")}
async function render() {
  try {
    if (currentPage === "dashboard") return await dashboard();
    if (currentPage === "employees") return await employeesPage();
    return await listPage(currentPage);
  } catch (e) {
    $("content").innerHTML = `<div class="panel error">${esc(e.message)}</div>`;
  }
}
async function dashboard(){const d=await api("/dashboard");$("content").innerHTML=`<div class="heading"><div><h1>Hospital dashboard</h1><div class="muted">Live summary from your hospital database</div></div></div><div class="cards">${[["Patients",d.patients],["Doctors",d.doctors],["Appointments",d.appointments],["Available beds",d.bedsAvailable]].map(x=>`<div class="card"><small>${x[0]}</small><strong>${x[1]}</strong></div>`).join("")}</div><div class="panel"><h2>Outstanding bills</h2><strong style="font-size:28px">${money(d.outstanding)}</strong><p class="muted">Total unpaid balance from billing records.</p></div><div class="panel"><h2>Quick actions</h2><p class="muted">Choose a module from the navigation to add and manage records.</p></div>`}

async function employeesPage() {
  const d = await api("/users");
  const employees = d.data || [];
  cache.employees = employees;

  $("content").innerHTML = `
    <div class="heading">
      <div>
        <h1>Employees</h1>
        <div class="muted">Manage hospital employee accounts</div>
      </div>
      <button class="primary" id="addEmployee">＋ Add Employee</button>
    </div>

    <div class="panel">
      <div class="toolbar">
        <input id="employeeSearch" placeholder="Search employees...">
      </div>
      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="employeeRows">
            ${employees.map(e => `
              <tr data-search="${esc([e.name,e.email,e.role].join(" ").toLowerCase())}">
                <td>${e.id}</td>
                <td>${esc(e.name)}</td>
                <td>${esc(e.email)}</td>
                <td>${esc(e.role)}</td>
                <td>${e.is_active ? pill("Active") : pill("Inactive")}</td>
                <td>
                  <button class="quiet"
                    data-employee-status="${e.id}"
                    data-next-status="${e.is_active ? 0 : 1}">
                    ${e.is_active ? "Deactivate" : "Activate"}
                  </button>
                </td>
              </tr>
            `).join("") || `<tr><td colspan="6">No employees found</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;

  $("addEmployee").onclick = openEmployeeForm;

  $("employeeSearch").oninput = e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll("#employeeRows tr[data-search]").forEach(r => {
      r.hidden = !r.dataset.search.includes(q);
    });
  };

  $("employeeRows").onclick = async e => {
    const btn = e.target.closest("[data-employee-status]");
    if (!btn) return;

    const id = btn.dataset.employeeStatus;
    const nextStatus = Number(btn.dataset.nextStatus);
    const action = nextStatus ? "activate" : "deactivate";

    if (!confirm(`Are you sure you want to ${action} this employee?`)) return;

    try {
      await api(`/users/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: nextStatus })
      });

      await render();
    } catch (err) {
      alert(err.message);
    }
  };
}

function openEmployeeForm() {
  editing = { p: "employees", id: null };

  $("dialogTitle").textContent = "Add Employee";
  $("formError").textContent = "";

  $("fields").innerHTML = `
    <label>
      Employee Name *
      <input name="name" type="text" required>
    </label>

    <label>
      Email *
      <input name="email" type="email" required>
    </label>

    <label>
      Password * (minimum 12 characters)
      <input name="password" type="password" minlength="12" required>
    </label>

    <label>
      Role *
      <select name="role" required>
        <option value="">Select Role</option>
        <option value="receptionist">Receptionist</option>
        <option value="doctor">Doctor</option>
        <option value="pharmacy">Pharmacy</option>
        <option value="lab">Lab Staff</option>
      </select>
    </label>
  `;

  $("dialog").hidden = false;
}

// Close the Add/Edit dialog
function closeDialog() {
  $("dialog").hidden = true;
  $("formError").textContent = "";
  editing = null;
}

$("closeDialog").addEventListener("click", closeDialog);
$("cancel").addEventListener("click", closeDialog);


// Open a form for adding or editing a record
function openForm(page, id = null) {
  const config = labels[page];
  const record = id
    ? (cache[page] || []).find(item => Number(item.id) === Number(id))
    : null;

  if (!config) return;

  editing = { p: page, id };

  $("dialogTitle").textContent =
    (id ? "Edit " : "Add ") + config.title;

  $("formError").textContent = "";

  $("fields").innerHTML = config.fields.map(field => {
    const [name, label, type, required, options] = field;
    const value = record ? record[name] ?? "" : "";

    if (type === "select") {
      return `
        <label>
          ${esc(label)}
          <select name="${esc(name)}" ${required ? "required" : ""}>
            <option value="">Select ${esc(label)}</option>
            ${(options || []).map(option => `
              <option value="${esc(option)}"
                ${String(value) === String(option) ? "selected" : ""}>
                ${esc(option)}
              </option>
            `).join("")}
          </select>
        </label>
      `;
    }

    return `
      <label>
        ${esc(label)}
        <input
          name="${esc(name)}"
          type="${esc(type)}"
          value="${esc(value)}"
          ${required ? "required" : ""}
          ${type === "number" ? 'min="0"' : ""}
        >
      </label>
    `;
  }).join("");

  $("dialog").hidden = false;
}


// Display a hospital module
async function listPage(page) {
  const config = labels[page];

  if (!config) {
    $("content").innerHTML = `<div class="panel error">Page not found.</div>`;
    return;
  }

  const response = await api("/" + page);
  const records = response.data || [];

  cache[page] = records;

  const role = currentRole || "admin";

  const canEdit =
    role === "admin" ||
    (role === "receptionist" &&
      ["patients", "appointments"].includes(page)) ||
    (role === "pharmacy" && page === "pharmacy") ||
    (role === "lab" && page === "lab");

  const canDelete = role === "admin";

  $("content").innerHTML = `
    <div class="heading">
      <div>
        <h1>${esc(config.title)}</h1>
        <div class="muted">Manage ${esc(config.title.toLowerCase())}</div>
      </div>

      ${canEdit ? `
        <button class="primary" id="addRecord">
          ＋ Add ${esc(config.title)}
        </button>
      ` : ""}
    </div>

    <div class="panel">
      <div class="toolbar">
        <input id="recordSearch" placeholder="Search records...">
      </div>

      <div class="tablewrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              ${config.fields.map(field => `<th>${esc(field[1])}</th>`).join("")}
              ${canEdit || canDelete ? "<th>Actions</th>" : ""}
            </tr>
          </thead>

          <tbody id="recordRows">
            ${records.map(record => `
              <tr data-search="${esc(
                config.fields.map(field => record[field[0]] ?? "").join(" ").toLowerCase()
              )}">
                <td>${record.id}</td>

                ${config.fields.map(field => {
                  const value = record[field[0]] ?? "";
                  return `<td>${field[0] === "status" ? pill(value) : esc(value)}</td>`;
                }).join("")}

                ${canEdit || canDelete ? `
                  <td>
                    ${canEdit ? `
                      <button class="quiet" data-edit="${record.id}">
                        Edit
                      </button>
                    ` : ""}

                    ${canDelete ? `
                      <button class="quiet" data-delete="${record.id}">
                        Delete
                      </button>
                    ` : ""}
                  </td>
                ` : ""}
              </tr>
            `).join("") || `
              <tr>
                <td colspan="${config.fields.length + 2}">
                  No records found
                </td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (canEdit) {
    $("addRecord").onclick = () => openForm(page);
  }

  $("recordSearch").oninput = event => {
    const query = event.target.value.toLowerCase();

    document.querySelectorAll("#recordRows tr[data-search]").forEach(row => {
      row.hidden = !row.dataset.search.includes(query);
    });
  };

  $("recordRows").onclick = async event => {
    const editButton = event.target.closest("[data-edit]");
    const deleteButton = event.target.closest("[data-delete]");

    if (editButton && canEdit) {
      openForm(page, Number(editButton.dataset.edit));
      return;
    }

    if (deleteButton && canDelete) {
      const id = deleteButton.dataset.delete;

      if (!confirm("Are you sure you want to delete this record?")) return;

      try {
        await api(`/${page}/${id}`, { method: "DELETE" });
        await render();
      } catch (error) {
        alert(error.message);
      }
    }
  };
};


// Save new and edited records
$("recordForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!editing) return;

  const { p, id } = editing;
  const formData = Object.fromEntries(new FormData(event.target));

  try {
    const url = p === "employees"
      ? "/users"
      : `/${p}${id ? "/" + id : ""}`;

    await api(url, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(formData)
    });

    closeDialog();
    await render();

  } catch (error) {
    $("formError").textContent = error.message;
  }
});

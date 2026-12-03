import "dotenv/config";

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || "localhost";
const BASE_URL = `http://${HOST}:${PORT}/api`;

interface StepResult {
  step: number;
  name: string;
  passed: boolean;
  details: string;
}

const results: StepResult[] = [];
let stepCounter = 0;

function check(name: string, condition: boolean, details: string) {
  stepCounter += 1;
  results.push({ step: stepCounter, name, passed: condition, details });
  const tag = condition ? "[PASS]" : "[FAIL]";
  console.log(`${tag} Paso ${stepCounter} - ${name}: ${details}`);
  if (!condition) {
    throw new Error(`Fallo en Paso ${stepCounter} (${name}): ${details}`);
  }
}

async function request(path: string, options: RequestInit = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
}

async function runE2E() {
  const stamp = Date.now();
  const testEmail = `e2e.user.${stamp}@banco.com`;
  const testAlias = `e2e.alias.${stamp}`;
  const initialPassword = "Password123";
  const newPassword = "NewPassword456";

  console.log("==============================================================");
  console.log(`[E2E] Flujo completo MVP - ApiBootcamp2026 (${BASE_URL})`);
  console.log("==============================================================\n");

  try {
    // Paso 1: Registro de usuario nuevo (y creacion automatica de cuenta)
    const regRes = await request("/users", {
      method: "POST",
      body: JSON.stringify({
        name: "Usuario",
        lastname: "PruebaE2E",
        email: testEmail,
        password: initialPassword,
      }),
    });
    check(
      "Registro de nuevo usuario",
      regRes.status === 201 && Boolean(regRes.data?._id) && !regRes.data?.password,
      `HTTP ${regRes.status}, usuario creado sin exponer password (id=${regRes.data?._id})`
    );

    // Paso 2: Login y emision de JWT con expiracion
    const loginRes = await request("/auth", {
      method: "POST",
      body: JSON.stringify({ email: testEmail, password: initialPassword }),
    });
    const token = loginRes.data?.accessToken as string;
    const payload = token
      ? JSON.parse(Buffer.from(token.split(".")[1], "base64").toString())
      : null;
    check(
      "Login y validacion de JWT con expiracion",
      loginRes.status === 200 && Boolean(token) && Boolean(payload?.exp),
      `HTTP ${loginRes.status}, token emitido con exp=${payload?.exp}`
    );

    const authHeaders = { Authorization: `Bearer ${token}` };

    // Paso 3: Consulta de perfil (/auth/me) y cuenta bancaria (/accounts/me)
    const meRes = await request("/auth/me", { headers: authHeaders });
    const accRes = await request("/accounts/me", { headers: authHeaders });
    check(
      "Consulta de perfil y cuenta autogenerada",
      meRes.status === 200 &&
        accRes.status === 200 &&
        accRes.data?.balance === 0 &&
        Boolean(accRes.data?.cvu) &&
        Boolean(accRes.data?.alias),
      `Saldo inicial=$${accRes.data?.balance}, CVU=${accRes.data?.cvu}, Alias=${accRes.data?.alias}`
    );

    // Paso 4: Modificacion de Alias
    const aliasRes = await request("/accounts/alias", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ alias: testAlias }),
    });
    check(
      "Actualizacion de Alias",
      aliasRes.status === 200 && aliasRes.data?.alias === testAlias,
      `Alias actualizado a '${aliasRes.data?.alias}'`
    );

    // Paso 5: Deposito de dinero ($10.000)
    const depositRes = await request("/accounts/deposit", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ amount: 10000 }),
    });
    check(
      "Deposito de fondos",
      depositRes.status === 200 && depositRes.data?.balance === 10000,
      `Deposito acreditado, nuevo saldo=$${depositRes.data?.balance}`
    );

    // Paso 6: Validaciones de reglas de negocio negativas
    const badDeposit = await request("/accounts/deposit", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ amount: 0 }),
    });
    const selfTransfer = await request("/accounts/transfer", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ destination: testAlias, amount: 500 }),
    });
    const overdraftTransfer = await request("/accounts/transfer", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ destination: "maria.finanzas", amount: 999999 }),
    });
    const deleteWithFunds = await request("/users", {
      method: "DELETE",
      headers: authHeaders,
    });
    check(
      "Validaciones de seguridad y reglas de negocio",
      badDeposit.status === 400 &&
        selfTransfer.status === 400 &&
        overdraftTransfer.status === 400 &&
        deleteWithFunds.status === 400,
      `Rechazo correcto (HTTP 400) en deposito=0, autotransferencia, descubierto y baja con saldo`
    );

    // Paso 7: Login cuenta destino (Maria) para medir saldo previo
    const mariaLogin = await request("/auth", {
      method: "POST",
      body: JSON.stringify({ email: "maria@banco.com", password: "12345678" }),
    });
    const mariaHeaders = { Authorization: `Bearer ${mariaLogin.data?.accessToken}` };
    const mariaBefore = await request("/accounts/me", { headers: mariaHeaders });
    const mariaBalanceBefore = mariaBefore.data?.balance ?? 0;

    // Paso 8: Transferencia de $4.000 hacia Maria (por alias)
    const transferRes = await request("/accounts/transfer", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ destination: "maria.finanzas", amount: 4000 }),
    });
    const mariaAfter = await request("/accounts/me", { headers: mariaHeaders });
    check(
      "Transferencia ACID entre cuentas",
      transferRes.status === 200 &&
        transferRes.data?.origin?.balance === 6000 &&
        mariaAfter.data?.balance === mariaBalanceBefore + 4000,
      `Origen=$${transferRes.data?.origin?.balance}, Destino=$${mariaAfter.data?.balance} (+4000)`
    );

    // Paso 9: Verificacion de historial y paginacion en ambas cuentas
    const originMovs = await request("/movements/me?page=1&limit=10", { headers: authHeaders });
    const destMovs = await request("/movements/me?page=1&limit=10", { headers: mariaHeaders });
    const latestOrigin = originMovs.data?.movements?.[0];
    const latestDest = destMovs.data?.movements?.[0];
    check(
      "Doble asiento contable y paginacion de movimientos",
      originMovs.status === 200 &&
        originMovs.data?.pagination?.total === 2 &&
        latestOrigin?.balanceAfter < latestOrigin?.balanceBefore &&
        latestDest?.balanceAfter > latestDest?.balanceBefore &&
        latestOrigin?.transferId === latestDest?.transferId,
      `Origen tiene 2 movimientos (saliente); Destino registro ingreso vinculado (transferId=${latestOrigin?.transferId})`
    );

    // Paso 10: Edicion de perfil conservando el mismo email
    const updateProfile = await request("/users", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        name: "UsuarioEditado",
        lastname: "MVP",
        email: testEmail,
      }),
    });
    check(
      "Edicion de perfil conservando email actual",
      updateProfile.status === 200 && updateProfile.data?.name === "UsuarioEditado",
      `HTTP ${updateProfile.status}, nombre actualizado a '${updateProfile.data?.name} ${updateProfile.data?.lastname}'`
    );

    // Paso 11: Cambio de contrasena y re-autenticacion
    const changePwd = await request("/auth/me/password", {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({ currentPassword: initialPassword, newPassword }),
    });
    const oldLogin = await request("/auth", {
      method: "POST",
      body: JSON.stringify({ email: testEmail, password: initialPassword }),
    });
    const newLogin = await request("/auth", {
      method: "POST",
      body: JSON.stringify({ email: testEmail, password: newPassword }),
    });
    check(
      "Cambio de contrasena y re-login",
      changePwd.status === 200 && oldLogin.status === 400 && newLogin.status === 200,
      `Clave anterior rechazada (400), nueva clave autenticada (200)`
    );

    // Paso 12: Vaciar saldo restante ($6.000) y eliminar cuenta con saldo $0.00
    const finalAuthHeaders = { Authorization: `Bearer ${newLogin.data?.accessToken}` };
    const drainTransfer = await request("/accounts/transfer", {
      method: "PATCH",
      headers: finalAuthHeaders,
      body: JSON.stringify({ destination: "maria.finanzas", amount: 6000 }),
    });
    const deleteRes = await request("/users", {
      method: "DELETE",
      headers: finalAuthHeaders,
    });
    const deletedLogin = await request("/auth", {
      method: "POST",
      body: JSON.stringify({ email: testEmail, password: newPassword }),
    });
    check(
      "Vaciado de saldo y baja logica de cuenta",
      drainTransfer.status === 200 &&
        drainTransfer.data?.origin?.balance === 0 &&
        deleteRes.status === 200 &&
        deletedLogin.status === 400,
      `Saldo en $0, cuenta eliminada (200) y acceso posterior bloqueado (400)`
    );

    // Paso 13: Verificacion de rol Administrador (RBAC)
    const adminLogin = await request("/auth", {
      method: "POST",
      body: JSON.stringify({ email: "admin@banco.com", password: "12345678" }),
    });
    const adminHeaders = { Authorization: `Bearer ${adminLogin.data?.accessToken}` };
    const adminUsers = await request("/users?page=1&limit=10", { headers: adminHeaders });
    const adminAccounts = await request("/accounts?page=1&limit=10", { headers: adminHeaders });
    const nonAdminBlock = await request("/users?page=1&limit=10", { headers: mariaHeaders });
    check(
      "Control de acceso por roles (Admin vs Cliente)",
      adminUsers.status === 200 && adminAccounts.status === 200 && nonAdminBlock.status === 403,
      `Admin accedio a usuarios (${adminUsers.data?.users?.length}) y cuentas (${adminAccounts.data?.accounts?.length}); cliente bloqueado con 403`
    );

    console.log("\n==============================================================");
    console.log(`[E2E COMPLETADO] ${results.length}/${results.length} pasos aprobados (100%)`);
    console.log("==============================================================");
  } catch (err: any) {
    console.error("\n==============================================================");
    console.error(`[E2E FALLIDO] ${err.message}`);
    console.error("==============================================================");
    process.exit(1);
  }
}

runE2E();

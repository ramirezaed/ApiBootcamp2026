import "dotenv/config";

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || "localhost";
const BASE_URL = `http://${HOST}:${PORT}/api`;

interface TestResult {
  category: string;
  name: string;
  passed: boolean;
  severity: "CRÍTICA" | "ALTA" | "MEDIA" | "BAJA" | "INFO";
  details: string;
}

const results: TestResult[] = [];

function record(res: TestResult) {
  results.push(res);
  const tag = res.passed ? "[PASS]" : `[FAIL - ${res.severity}]`;
  console.log(`${tag} [${res.category}] ${res.name}: ${res.details}`);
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

async function runTests() {
  console.log("==================================================");
  console.log(`[TEST] Iniciando bateria de pruebas sobre la API (${BASE_URL})`);
  console.log("[INFO] Asegurate de haber ejecutado 'npm run seed' antes de correr este test.");
  console.log("==================================================\n");

  // 1. Login Admin y Usuario
  let adminToken = "";
  let lucasToken = "";
  let mariaToken = "";

  const adminLogin = await request("/auth", {
    method: "POST",
    body: JSON.stringify({ email: "admin@banco.com", password: "12345678" }),
  });
  if (adminLogin.ok && adminLogin.data?.accessToken) {
    adminToken = adminLogin.data.accessToken;
    record({
      category: "Auth",
      name: "Login Admin",
      passed: true,
      severity: "INFO",
      details: "Login exitoso",
    });
  } else {
    record({
      category: "Auth",
      name: "Login Admin",
      passed: false,
      severity: "CRÍTICA",
      details: `No se pudo loguear admin: ${JSON.stringify(adminLogin.data)}`,
    });
  }

  const lucasLogin = await request("/auth", {
    method: "POST",
    body: JSON.stringify({ email: "lucas@banco.com", password: "12345678" }),
  });
  if (lucasLogin.ok) lucasToken = lucasLogin.data.accessToken;

  const mariaLogin = await request("/auth", {
    method: "POST",
    body: JSON.stringify({ email: "maria@banco.com", password: "12345678" }),
  });
  if (mariaLogin.ok) mariaToken = mariaLogin.data.accessToken;

  // 2. Comprobar expiracion del JWT
  if (lucasToken) {
    try {
      const payloadBase64 = lucasToken.split(".")[1];
      const payload = JSON.parse(Buffer.from(payloadBase64, "base64").toString());
      if (!payload.exp) {
        record({
          category: "Seguridad / JWT",
          name: "Expiracion de Token",
          passed: false,
          severity: "ALTA",
          details: "El JWT se firma sin propiedad 'expiresIn'. Los tokens emitidos son eternos.",
        });
      } else {
        record({
          category: "Seguridad / JWT",
          name: "Expiracion de Token",
          passed: true,
          severity: "INFO",
          details: `Token expira en ${payload.exp}`,
        });
      }
    } catch (e: any) {
      // ignore
    }
  }

  // 3. Test Bug: Actualizar perfil con el mismo email que ya tiene el usuario
  const updateSameEmail = await request("/users", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${lucasToken}` },
    body: JSON.stringify({ email: "lucas@banco.com", name: "Lucas Modificado" }),
  });

  if (updateSameEmail.status === 409) {
    record({
      category: "Logica de Negocio",
      name: "Update Perfil con mismo email",
      passed: false,
      severity: "ALTA",
      details:
        "Falla con 409 'El email ya esta registrado por otro usuario'. El servicio userService.update no comprueba si el email encontrado pertenece al mismo usuario que esta editando su perfil.",
    });
  } else if (updateSameEmail.ok) {
    record({
      category: "Logica de Negocio",
      name: "Update Perfil con mismo email",
      passed: true,
      severity: "INFO",
      details: "Permite actualizar perfil conservando su email actual.",
    });
  } else {
    record({
      category: "Logica de Negocio",
      name: "Update Perfil con mismo email",
      passed: false,
      severity: "MEDIA",
      details: `Respuesta inesperada: ${updateSameEmail.status}`,
    });
  }

  // 4. Test Bug: DAO findById con objeto { _id: id, deletedAt: null }
  const getMeAuth = await request("/auth/me", {
    headers: { Authorization: `Bearer ${lucasToken}` },
  });
  const lucasUserId = getMeAuth.data?._id;

  const getUserById = await request(`/users/${lucasUserId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });

  if (!getUserById.ok) {
    record({
      category: "Base de Datos / DAO",
      name: "userDao.findByid con objeto",
      passed: false,
      severity: "ALTA",
      details: `GET /users/:id fallo con status ${getUserById.status} (${JSON.stringify(getUserById.data)}). userDao.findByid usa Users.findById({ _id, deletedAt: null }) en lugar de findOne.`,
    });
  } else {
    record({
      category: "Base de Datos / DAO",
      name: "userDao.findByid con objeto",
      passed: true,
      severity: "INFO",
      details: "Obtuvo usuario correctamente por ID.",
    });
  }

  // 5. Test Bug: movementsDao.count() global
  const movementsRes = await request("/movements/me?page=1&limit=5", {
    headers: { Authorization: `Bearer ${lucasToken}` },
  });

  if (movementsRes.ok) {
    const totalReturned = movementsRes.data?.pagination?.total;
    const itemsCount = movementsRes.data?.movements?.length;
    if (totalReturned > itemsCount && totalReturned === 5) {
      record({
        category: "Seguridad / Fuga de Datos",
        name: "Conteo global de movimientos",
        passed: false,
        severity: "ALTA",
        details: `pagination.total reporta ${totalReturned} movimientos (el total de toda la base de datos) en vez de solo los ${itemsCount} movimientos de Lucas. movementsDao.count() no filtra por cuenta.`,
      });
    } else {
      record({
        category: "Logica de Negocio",
        name: "Conteo global de movimientos",
        passed: true,
        severity: "INFO",
        details: `Conteo correcto: ${totalReturned}`,
      });
    }
  }

  // 6. Test Operacion Transferencia a si mismo
  const transferToSelf = await request("/accounts/transfer", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${lucasToken}` },
    body: JSON.stringify({ destination: "lucas.dev", amount: 100 }),
  });

  if (transferToSelf.status === 400) {
    record({
      category: "Logica Financiera",
      name: "Transferencia a uno mismo",
      passed: true,
      severity: "INFO",
      details: "Rechazo correctamente transferirse a la propia cuenta (400).",
    });
  } else {
    record({
      category: "Logica Financiera",
      name: "Transferencia a uno mismo",
      passed: false,
      severity: "ALTA",
      details: `Permitio o respondio inesperadamente: ${transferToSelf.status}`,
    });
  }

  // 7. Test Transferencia con saldo insuficiente
  const transferOverdraft = await request("/accounts/transfer", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${lucasToken}` },
    body: JSON.stringify({ destination: "maria.finanzas", amount: 9999999 }),
  });

  if (transferOverdraft.status === 400) {
    record({
      category: "Logica Financiera",
      name: "Transferencia sin saldo suficiente",
      passed: true,
      severity: "INFO",
      details: "Rechazo correctamente la transferencia por saldo insuficiente (400).",
    });
  } else {
    record({
      category: "Logica Financiera",
      name: "Transferencia sin saldo suficiente",
      passed: false,
      severity: "CRÍTICA",
      details: `No rechazo descubierto: ${transferOverdraft.status}`,
    });
  }

  // 8. Test Deposito monto negativo o cero
  const depositZero = await request("/accounts/deposit", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${lucasToken}` },
    body: JSON.stringify({ amount: 0 }),
  });

  if (depositZero.status === 400) {
    record({
      category: "Validacion de Entrada",
      name: "Deposito monto 0 o negativo",
      passed: true,
      severity: "INFO",
      details: "Rechazo correctamente deposito de $0 (400).",
    });
  } else {
    record({
      category: "Validacion de Entrada",
      name: "Deposito monto 0 o negativo",
      passed: false,
      severity: "MEDIA",
      details: `Acepto o devolvio codigo inesperado: ${depositZero.status}`,
    });
  }

  // 9. Test Debito sin registro en movimientos ni validacion negativa
  const debitAttempt = await request("/accounts/debit", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${lucasToken}` },
    body: JSON.stringify({ amount: 100 }),
  });

  if (debitAttempt.status === 404) {
    record({
      category: "Arquitectura / Codigo Incompleto",
      name: "Endpoint de Debito ausente",
      passed: false,
      severity: "MEDIA",
      details:
        "accountsService.debit existe en el codigo con logica bancaria, pero no esta expuesto en accountsRoutes ni en controller.",
    });
  }

  // 10. Test Eliminacion de usuario con saldo disponible
  const deleteWithBalance = await request("/users", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${lucasToken}` },
  });

  if (deleteWithBalance.status === 400) {
    record({
      category: "Reglas de Negocio",
      name: "Eliminacion de usuario con saldo",
      passed: true,
      severity: "INFO",
      details: "Bloqueo correctamente la eliminacion porque la cuenta tiene dinero disponible.",
    });
  } else {
    record({
      category: "Reglas de Negocio",
      name: "Eliminacion de usuario con saldo",
      passed: false,
      severity: "ALTA",
      details: `Permitio eliminar cuenta con saldo o codigo inesperado: ${deleteWithBalance.status}`,
    });
  }

  // 11. Test de autorizacion Admin: Intento de listar usuarios como cliente normal
  const usersForbidden = await request("/users", {
    headers: { Authorization: `Bearer ${lucasToken}` },
  });

  if (usersForbidden.status === 403) {
    record({
      category: "Control de Accesos / RBAC",
      name: "Proteccion de ruta /users para no-admin",
      passed: true,
      severity: "INFO",
      details: "Bloqueo acceso a usuario no administrador con 403.",
    });
  } else {
    record({
      category: "Control de Accesos / RBAC",
      name: "Proteccion de ruta /users para no-admin",
      passed: false,
      severity: "CRÍTICA",
      details: `Fallo de seguridad, devolvio status: ${usersForbidden.status}`,
    });
  }

  console.log("\n==================================================");
  console.log("RESUMEN DE PRUEBAS:");
  const fails = results.filter((r) => !r.passed);
  console.log(`Total pruebas: ${results.length} | Exitosas: ${results.length - fails.length} | Fallas detectadas: ${fails.length}`);
  console.log("==================================================");
}

runTests();

import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { Users } from "../api/user/model";
import { Accounts } from "../api/account/model";
import { Movements } from "../api/movements/model";

async function seed() {
  try {
    console.log("[SEED] Conectando a la base de datos...");
    await mongoose.connect(process.env.DB_URI!);
    console.log("[SEED] Conexion establecida con MongoDB");

    console.log("[SEED] Limpiando datos previos...");
    await Promise.all([
      Users.deleteMany({}),
      Accounts.deleteMany({}),
      Movements.deleteMany({}),
    ]);

    console.log("[SEED] Creando usuarios y cuentas de prueba...");
    const hashedPassword = await bcrypt.hash("12345678", 10);

    // 1. Usuario Administrador
    const adminUser = await Users.create({
      name: "Admin",
      lastname: "Sistema",
      email: "admin@banco.com",
      password: hashedPassword,
      isAdmin: true,
    });

    const adminAccount = await Accounts.create({
      user: adminUser._id,
      name: "Cuenta Corriente Admin",
      cvu: "0000911111",
      alias: "admin.banco",
      balance: 150000,
    });

    // 2. Usuario Cliente 1 (Lucas)
    const lucasUser = await Users.create({
      name: "Lucas",
      lastname: "Developer",
      email: "lucas@banco.com",
      password: hashedPassword,
      isAdmin: false,
    });

    const lucasAccount = await Accounts.create({
      user: lucasUser._id,
      name: "Cuenta Sueldo",
      cvu: "0000922222",
      alias: "lucas.dev",
      balance: 50000,
    });

    // 3. Usuario Cliente 2 (Maria)
    const mariaUser = await Users.create({
      name: "Maria",
      lastname: "Gomez",
      email: "maria@banco.com",
      password: hashedPassword,
      isAdmin: false,
    });

    const mariaAccount = await Accounts.create({
      user: mariaUser._id,
      name: "Cuenta Ahorro",
      cvu: "0000933333",
      alias: "maria.finanzas",
      balance: 35000,
    });

    console.log("[SEED] Creando movimientos de prueba iniciales...");

    // Deposito inicial de Admin
    await Movements.create({
      type: "deposit",
      account: adminAccount._id,
      amount: 150000,
      balanceBefore: 0,
      balanceAfter: 150000,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24), // Ayer
    });

    // Deposito inicial de Lucas
    await Movements.create({
      type: "deposit",
      account: lucasAccount._id,
      amount: 55000,
      balanceBefore: 0,
      balanceAfter: 55000,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 12),
    });

    // Deposito inicial de Maria
    await Movements.create({
      type: "deposit",
      account: mariaAccount._id,
      amount: 30000,
      balanceBefore: 0,
      balanceAfter: 30000,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 10),
    });

    // Transferencia de Lucas a Maria ($5,000)
    const transferId = new mongoose.Types.ObjectId();

    await Movements.create({
      type: "transfer",
      account: lucasAccount._id,
      amount: 5000,
      transferId,
      counterpartAccount: mariaAccount._id,
      balanceBefore: 55000,
      balanceAfter: 50000,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2), // Hace 2 horas
    });

    await Movements.create({
      type: "transfer",
      account: mariaAccount._id,
      amount: 5000,
      transferId,
      counterpartAccount: lucasAccount._id,
      balanceBefore: 30000,
      balanceAfter: 35000,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2),
    });

    console.log("[SEED] Seed ejecutada con exito");
    console.log("--------------------------------------------------");
    console.log("Credenciales de prueba generadas:");
    console.log("1. ADMIN:");
    console.log("   Email:    admin@banco.com");
    console.log("   Password: 12345678");
    console.log("   Alias:    admin.banco | Saldo: $150,000.00");
    console.log("2. USUARIO LUCAS:");
    console.log("   Email:    lucas@banco.com");
    console.log("   Password: 12345678");
    console.log("   Alias:    lucas.dev   | Saldo: $50,000.00");
    console.log("3. USUARIO MARIA:");
    console.log("   Email:    maria@banco.com");
    console.log("   Password: 12345678");
    console.log("   Alias:    maria.finanzas | Saldo: $35,000.00");
    console.log("--------------------------------------------------");

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error("[ERROR] Error ejecutando seed:", err);
    process.exit(1);
  }
}

seed();

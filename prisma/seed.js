import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Start seeding...");

  // ลบข้อมูลเก่า ป้องกัน unique error
  await prisma.payment.deleteMany();
  await prisma.queueSession.deleteMany();
  await prisma.table.deleteMany();
  await prisma.user.deleteMany();

  // 1. Users
  const somchai = await prisma.user.create({
    data: {
      name: "Somchai Jaidee",
      phone: "0891112222",
      email: "somchai@example.com",
      password: "hashed-password",
      balance: 500,
      membershipPoints: 20,
      totalPlayedHours: 12,
    },
  });

  const somsri = await prisma.user.create({
    data: {
      name: "Somsri Dee",
      phone: "0861234567",
      email: "somsri@example.com",
      password: "hashed-password",
      balance: 300,
      membershipPoints: 10,
      totalPlayedHours: 8,
    },
  });

  const anucha = await prisma.user.create({
    data: {
      name: "Anucha Wong",
      phone: "0812345678",
      email: "anucha@example.com",
      password: "hashed-password",
      balance: 1000,
      membershipPoints: 35,
      totalPlayedHours: 25,
    },
  });

  const guest = await prisma.user.create({
    data: {
      name: "Guest Player",
      phone: "0800000000",
      email: null,
      password: null,
    },
  });

  // 2. Tables
  const table1 = await prisma.table.create({
    data: { number: 1, type: "SNOOKER", status: "MAINTENANCE", hourlyRate: 150 },
  });
  const table2 = await prisma.table.create({
    data: { number: 2, type: "POOL", status: "AVAILABLE", hourlyRate: 120 },
  });
  const table3 = await prisma.table.create({
    data: { number: 3, type: "POOL", status: "IN_USE", hourlyRate: 120 },
  });
  const table4 = await prisma.table.create({
    data: { number: 4, type: "SNOOKER", status: "IN_USE", hourlyRate: 200 },
  });
  const table5 = await prisma.table.create({
    data: { number: 5, type: "POOL", status: "AVAILABLE", hourlyRate: 100 },
  });

  // helper function
  async function createCompletedSession(userId, tableId, start, end, price, method) {
    const session = await prisma.queueSession.create({
      data: {
        userId,
        tableId,
        gameType: "POOL",
        startTime: new Date(start),
        endTime: new Date(end),
        duration: (new Date(end) - new Date(start)) / (1000 * 60 * 60),
        status: "COMPLETED",
        totalPrice: price,
      },
    });

    await prisma.payment.create({
      data: {
        userId,
        queueSessionId: session.id,
        amount: price,
        method, // ต้องตรงกับ enum PaymentMethod เช่น "CASH" | "QR_PAYMENT" | "BANK_TRANSFER"
        status: "PAID",
        paidAt: new Date(end),
      },
    });
  }

  // 3. Completed sessions + payments
  await createCompletedSession(somchai.id, table1.id, "2025-09-20T14:00:00Z", "2025-09-20T16:00:00Z", 300, "CASH");
  await createCompletedSession(somchai.id, table2.id, "2025-09-22T15:30:00Z", "2025-09-22T17:00:00Z", 180, "QR_PAYMENT");

  await createCompletedSession(somsri.id, table5.id, "2025-09-18T12:00:00Z", "2025-09-18T13:30:00Z", 150, "CASH");
  await createCompletedSession(somsri.id, table4.id, "2025-09-21T10:00:00Z", "2025-09-21T12:00:00Z", 400, "BANK_TRANSFER");

  await createCompletedSession(anucha.id, table1.id, "2025-09-19T09:00:00Z", "2025-09-19T11:30:00Z", 375, "CASH");
  await createCompletedSession(anucha.id, table2.id, "2025-09-23T19:00:00Z", "2025-09-23T22:00:00Z", 360, "QR_PAYMENT");

  // 4. Active sessions (WAITING / PLAYING)
  await prisma.queueSession.create({
    data: {
      userId: somchai.id,
      tableId: table3.id,
      gameType: "SNOOKER",
      startTime: new Date(),
      status: "PLAYING",
      totalPrice: 0,
    },
  });

  await prisma.queueSession.create({
    data: {
      userId: somsri.id,
      tableId: table4.id,
      gameType: "POOL",
      startTime: new Date(),
      status: "WAITING",
      totalPrice: 0,
    },
  });

  // 5. Guest Session
  await prisma.queueSession.create({
    data: {
      userId: guest.id,
      tableId: table5.id,
      gameType: "SNOOKER",
      startTime: new Date("2025-09-23T13:00:00Z"),
      endTime: new Date("2025-09-23T14:00:00Z"),
      duration: 1,
      status: "COMPLETED",
      totalPrice: 150,
      guestName: "Walk-in Guest",
      guestPhone: "0812345678",
    },
  });

  console.log("✅ Seeding finished with history + active sessions");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Start seeding...");

  // ลบของเก่าก่อน เพื่อกัน unique error เวลา rerun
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
    data: { number: 1, type: "SNOOKER", status: "AVAILABLE", hourlyRate: 150 },
  });

  const table2 = await prisma.table.create({
    data: { number: 2, type: "POOL", status: "AVAILABLE", hourlyRate: 120 },
  });

  // 3. QueueSessions + Payments (Mock History)
  const session1 = await prisma.queueSession.create({
    data: {
      userId: somchai.id,
      tableId: table1.id,
      gameType: "SNOOKER",
      startTime: new Date("2025-09-20T14:00:00Z"),
      endTime: new Date("2025-09-20T16:00:00Z"),
      duration: 2,
      status: "COMPLETED",
      totalPrice: 300,
    },
  });

  await prisma.payment.create({
    data: {
      userId: somchai.id,
      queueSessionId: session1.id,
      amount: 300,
      method: "CASH",
      status: "PAID",
      paidAt: new Date("2025-09-20T16:05:00Z"),
    },
  });

  const session2 = await prisma.queueSession.create({
    data: {
      userId: somchai.id,
      tableId: table2.id,
      gameType: "POOL",
      startTime: new Date("2025-09-22T15:30:00Z"),
      endTime: new Date("2025-09-22T17:00:00Z"),
      duration: 1.5,
      status: "COMPLETED",
      totalPrice: 180,
    },
  });

  await prisma.payment.create({
    data: {
      userId: somchai.id,
      queueSessionId: session2.id,
      amount: 180,
      method: "QR_PAYMENT",
      status: "PAID",
      paidAt: new Date("2025-09-22T17:05:00Z"),
    },
  });

  // 4. Guest Session
  await prisma.queueSession.create({
    data: {
      userId: guest.id,
      tableId: table1.id,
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

  console.log("✅ Seeding finished.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

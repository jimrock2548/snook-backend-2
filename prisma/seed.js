import {
  PrismaClient,
  TableType,
  TableStatus,
  PaymentMethod,
  PaymentStatus,
} from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Start seeding...");


  await prisma.payment.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.table.deleteMany();
  await prisma.user.deleteMany();

  // ------------------------
  // 1. Users
  // ------------------------
  const somchai = await prisma.user.upsert({
    where: { email: "somchai@example.com" },
    update: {},
    create: {
      name: "Somchai Jaidee",
      phone: "0891112222",
      email: "somchai@example.com",
      password: "$argon2id$v=19$m=65536,t=3,p=4$NGgHVn79cBHdP74YPQUfvA$eaib+1pBSnoWSAFWq5DQ44blunl35ogOwHd4tozyqs4",
      balance: 500,
      membershipPoints: 20,
      totalPlayedHours: 12,
    },
  });

  const guest = await prisma.user.upsert({
    where: { phone: "0800000000" },
    update: {},
    create: {
      name: "Guest Player",
      phone: "0800000000",
      email: null,
      password: null,
    },
  });

  // ------------------------
  // 2. Tables
  // ------------------------
  await prisma.table.createMany({
    data: [
      { number: 1, type: TableType.SNOOKER, status: TableStatus.ACTIVE, hourlyRate: 150 },
      { number: 2, type: TableType.POOL, status: TableStatus.ACTIVE, hourlyRate: 120 },
      { number: 3, type: TableType.POOL, status: TableStatus.ACTIVE, hourlyRate: 120 },
      { number: 4, type: TableType.SNOOKER, status: TableStatus.MAINTENANCE, hourlyRate: 150 },
      { number: 5, type: TableType.SNOOKER, status: TableStatus.ACTIVE, hourlyRate: 200 },
    ],
    skipDuplicates: true,
  });



  const tables = await prisma.table.findMany();

  const table1 = tables.find((t) => t.number === 1);
  const table2 = tables.find((t) => t.number === 2);

  // ------------------------
  // 3. Reservations + Payments
  // ------------------------
  const session1 = await prisma.reservation.create({
    data: {
      userId: somchai.id,
      tableId: table1.id,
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
      reservationId: session1.id,
      amount: 300,
      method: PaymentMethod.CASH,
      status: PaymentStatus.PAID,
      paidAt: new Date("2025-09-20T16:05:00Z"),
    },
  });

  const session2 = await prisma.reservation.create({
    data: {
      userId: somchai.id,
      tableId: table2.id,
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
      reservationId: session2.id,
      amount: 180,
      method: PaymentMethod.QR_PAYMENT,
      status: PaymentStatus.PAID,
      paidAt: new Date("2025-09-22T17:05:00Z"),
    },
  });

  // ------------------------
  // 4. Guest Reservation
  // ------------------------
  await prisma.reservation.create({
    data: {
      userId: guest.id,
      tableId: table1.id,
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

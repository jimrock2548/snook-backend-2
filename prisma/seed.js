import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  // Mock Users
  await prisma.user.createMany({
    data: [
      {
        name: "Somchai Jaidee",
        phone: "0891112222",
        email: "somchai@example.com",
        password: "hashed-password",
        balance: 500,
        membershipPoints: 20,
        totalPlayedHours: 12,
      },
      {
        name: "Guest Player",
        phone: "0800000000",
        email: null,
        password: null,
      },
    ],
  });

  // Mock Tables
  await prisma.table.createMany({
    data: [
      { number: 1, type: "SNOOKER", status: "AVAILABLE", hourlyRate: 150 },
      { number: 2, type: "POOL", status: "IN_USE", hourlyRate: 120 },
      { number: 3, type: "SNOOKER", status: "MAINTENANCE", hourlyRate: 150 },
    ],
  });
}

main()
  .then(() => console.log("✅ Mock data created"))
  .catch((e) => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });

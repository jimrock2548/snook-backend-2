// prisma/seed.js
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  // ใช้เบอร์ 0000000000 สำหรับ guest กลาง (ต้อง unique)
  const guest = await prisma.user.upsert({
    where: { phone: "0000000000" },
    update: {},
    create: {
      name: "Walk-in Guest",
      phone: "0000000000",
      email: null,
      password: null,
      balance: 0,
      membershipPoints: 0,
      totalPlayedHours: 0,
    },
  });

  console.log("✅ Walk-in Guest user created or already exists.");
  console.log("👉 GUEST_USER_ID =", guest.id);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error("❌ Error seeding guest user:", e);
    await prisma.$disconnect();
    process.exit(1);
  });

import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("Seeding database...");

  // 1. Create services

  const services = [];

  for (let i = 1; i <= 3; i++) {
    const service = await prisma.service.upsert({
      where: {
        name: `Service ${i}`,
      },
      update: {},
      create: {
        name: `Service ${i}`,
        description: `Description for Service ${i}`,
      },
    });

    services.push(service);
  }

  console.log("Services created");

  // 2. Create providers

  const providers = [];

  const quotaPeriodStart = new Date();

  const quotaPeriodEnd = new Date(
    Date.UTC(
      quotaPeriodStart.getUTCFullYear(),
      quotaPeriodStart.getUTCMonth() + 1,
      1
    )
  );

  for (let i = 1; i <= 8; i++) {
    const provider = await prisma.provider.upsert({
      where: {
        providerNumber: i,
      },
      update: {},
      create: {
        name: `Provider ${i}`,
        providerNumber: i,
        email: `provider${i}@example.com`,
        isActive: true,
        monthlyQuota: 10,
        usedQuota: 0,
        quotaPeriodStart,
        quotaPeriodEnd,
      },
    });

    providers.push(provider);
  }

  console.log("Providers created");

  // 3. Define provider-service mappings

  const mappings = [
    // Service 1
    { provider: 1, service: 1, isMandatory: true },
    { provider: 2, service: 1, isMandatory: false },
    { provider: 3, service: 1, isMandatory: false },
    { provider: 4, service: 1, isMandatory: false },

    // Service 2
    { provider: 5, service: 2, isMandatory: true },
    { provider: 6, service: 2, isMandatory: false },
    { provider: 7, service: 2, isMandatory: false },
    { provider: 8, service: 2, isMandatory: false },

    // Service 3
    { provider: 1, service: 3, isMandatory: true },
    { provider: 2, service: 3, isMandatory: false },
    { provider: 3, service: 3, isMandatory: false },
    { provider: 4, service: 3, isMandatory: true },
    { provider: 5, service: 3, isMandatory: false },
    { provider: 6, service: 3, isMandatory: false },
    { provider: 7, service: 3, isMandatory: false },
    { provider: 8, service: 3, isMandatory: false },
  ];

  for (const mapping of mappings) {
    const providerId = providers[mapping.provider - 1].id;
    const serviceId = services[mapping.service - 1].id;

    await prisma.providerService.upsert({
      where: {
        providerId_serviceId: {
          providerId,
          serviceId,
        },
      },
      update: {
        isMandatory: mapping.isMandatory,
      },
      create: {
        providerId,
        serviceId,
        isMandatory: mapping.isMandatory,
      },
    });
  }

  console.log("Provider-service mappings created");

  // 4. Initialize allocation rotation

  for (const service of services) {
    await prisma.allocationRotation.upsert({
      where: {
        serviceId: service.id,
      },
      update: {},
      create: {
        serviceId: service.id,
        cursor: 0,
      },
    });
  }

  console.log("Allocation rotations created");

  console.log("Database seeded successfully!");
}

main()
  .catch((error) => {
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
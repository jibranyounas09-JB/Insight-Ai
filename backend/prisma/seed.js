const { PrismaClient, UserRole, ModelType, JobStatus } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const analyst = await prisma.user.upsert({
    where: { email: "demo@insightai.io" },
    update: {
      name: "Alex Johnson",
      role: UserRole.ANALYST,
      isEmailVerified: true,
      avatar: "AJ",
      lastLoginAt: new Date(),
    },
    create: {
      email: "demo@insightai.io",
      name: "Alex Johnson",
      role: UserRole.ANALYST,
      isEmailVerified: true,
      avatar: "AJ",
      passwordHash: "demo_seed_only_hash",
    },
  });

  const manager = await prisma.user.upsert({
    where: { email: "manager@insightai.io" },
    update: {
      name: "Sarah Williams",
      role: UserRole.MANAGER,
      isEmailVerified: true,
      avatar: "SW",
      lastLoginAt: new Date(),
    },
    create: {
      email: "manager@insightai.io",
      name: "Sarah Williams",
      role: UserRole.MANAGER,
      isEmailVerified: true,
      avatar: "SW",
      googleSub: "google-seed-sub-001",
    },
  });

  const job = await prisma.datasetJob.upsert({
    where: { externalJobId: "5159bd3b-e3fe-4e93-97d0-042b5034b51f" },
    update: {
      userId: analyst.id,
      filename: "Customers_Sales_Report.csv",
      status: JobStatus.COMPLETED,
      progress: 100,
      step: "Exporting clean data",
      cleanedFilename: "Customers_Sales_Report_5159bd3b-e3fe-4e93-97d0-042b5034b51f_cleaned.csv",
      bestModelName: "Random Forest",
      bestModelAccuracy: 92.4,
    },
    create: {
      externalJobId: "5159bd3b-e3fe-4e93-97d0-042b5034b51f",
      userId: analyst.id,
      filename: "Customers_Sales_Report.csv",
      status: JobStatus.COMPLETED,
      progress: 100,
      step: "Exporting clean data",
      cleanedFilename: "Customers_Sales_Report_5159bd3b-e3fe-4e93-97d0-042b5034b51f_cleaned.csv",
      bestModelName: "Random Forest",
      bestModelAccuracy: 92.4,
    },
  });

  await prisma.cleaningSummary.upsert({
    where: { datasetJobId: job.id },
    update: {
      rowsProcessed: 5000,
      columnsDetected: 18,
      duplicatesRemoved: 45,
      nullsFilled: 132,
      columnsDropped: ["notes"],
      numericColumnsStandardized: ["sales", "profit", "quantity"],
      dateColumnsStandardized: ["order_date"],
      textColumnsTrimmed: ["customer_name", "region"],
      columnNames: ["order_date", "customer_name", "region", "sales", "profit", "quantity"],
      aiAnalysis: {
        is_labeled: true,
        label_name: "profit",
        problem_type: "regression",
        suggested_model_type: "supervised",
      },
      message: "Seeded cleaning summary for integration testing.",
    },
    create: {
      datasetJobId: job.id,
      rowsProcessed: 5000,
      columnsDetected: 18,
      duplicatesRemoved: 45,
      nullsFilled: 132,
      columnsDropped: ["notes"],
      numericColumnsStandardized: ["sales", "profit", "quantity"],
      dateColumnsStandardized: ["order_date"],
      textColumnsTrimmed: ["customer_name", "region"],
      columnNames: ["order_date", "customer_name", "region", "sales", "profit", "quantity"],
      aiAnalysis: {
        is_labeled: true,
        label_name: "profit",
        problem_type: "regression",
        suggested_model_type: "supervised",
      },
      message: "Seeded cleaning summary for integration testing.",
    },
  });

  let trainingRun = await prisma.trainingRun.findFirst({
    where: {
      datasetJobId: job.id,
      modelType: ModelType.SUPERVISED,
      targetLabel: "profit",
    },
    orderBy: { createdAt: "desc" },
  });

  if (!trainingRun) {
    trainingRun = await prisma.trainingRun.create({
      data: {
        datasetJobId: job.id,
        userId: analyst.id,
        modelType: ModelType.SUPERVISED,
        targetLabel: "profit",
        bestModelName: "Random Forest",
        bestModelAccuracy: 92.4,
        completedAt: new Date(),
      },
    });
  }

  const seededModelResults = [
    { name: "Random Forest", accuracy: 92.4, rank: 1 },
    { name: "XGBoost", accuracy: 90.8, rank: 2 },
    { name: "Neural Network", accuracy: 88.9, rank: 3 },
  ];

  for (const result of seededModelResults) {
    await prisma.trainingModelResult.upsert({
      where: {
        trainingRunId_name: {
          trainingRunId: trainingRun.id,
          name: result.name,
        },
      },
      update: {
        accuracy: result.accuracy,
        rank: result.rank,
        status: "done",
      },
      create: {
        trainingRunId: trainingRun.id,
        name: result.name,
        accuracy: result.accuracy,
        rank: result.rank,
        status: "done",
      },
    });
  }

  let dashboard = await prisma.dashboardProject.findFirst({
    where: {
      userId: analyst.id,
      datasetJobId: job.id,
      title: "Sales Performance Dashboard",
    },
  });

  if (!dashboard) {
    dashboard = await prisma.dashboardProject.create({
      data: {
        userId: analyst.id,
        datasetJobId: job.id,
        title: "Sales Performance Dashboard",
        modelType: ModelType.SUPERVISED,
        selectedModel: "Random Forest",
        selectedModels: ["Random Forest", "XGBoost"],
        chartTheme: "teal",
        stylingBgColor: "#F8FAFC",
      },
    });
  }

  const existingWidget = await prisma.dashboardWidget.findFirst({
    where: {
      projectId: dashboard.id,
      widgetId: 0,
    },
  });

  if (!existingWidget) {
    await prisma.dashboardWidget.createMany({
      data: [
        {
          projectId: dashboard.id,
          widgetId: 0,
          type: "title_widget",
          title: "Sales Performance Dashboard",
          size: "full",
          displayOrder: 0,
          explanation: "Executive summary of uploaded sales dataset.",
          payload: { text: "Sales Performance Dashboard" },
        },
        {
          projectId: dashboard.id,
          widgetId: 1,
          type: "kpi_card",
          title: "Total Sales",
          size: "narrow",
          displayOrder: 1,
          explanation: "Total sales across current dataset.",
          payload: { label: "Sales", value: "1.24M", subtitle: "All regions" },
        },
      ],
    });
  }

  await prisma.dashboardShare.upsert({
    where: { shareId: "027c0f07-8da6-4067-b412-aa04c4c826a8" },
    update: {
      state: {
        version: 1,
        projectTitle: "Sales Performance Dashboard",
        chartTheme: "teal",
      },
      projectId: dashboard.id,
      datasetJobId: job.id,
      createdById: analyst.id,
    },
    create: {
      shareId: "027c0f07-8da6-4067-b412-aa04c4c826a8",
      state: {
        version: 1,
        projectTitle: "Sales Performance Dashboard",
        chartTheme: "teal",
      },
      projectId: dashboard.id,
      datasetJobId: job.id,
      createdById: analyst.id,
    },
  });

  const session = await prisma.dashboardChatSession.create({
    data: {
      userId: manager.id,
      datasetJobId: job.id,
      projectId: dashboard.id,
      modelType: ModelType.SUPERVISED,
      selectedModel: "Random Forest",
      selectedModels: ["Random Forest", "XGBoost"],
      title: "Seed Chat Session",
    },
  });

  await prisma.dashboardChatMessage.createMany({
    data: [
      {
        sessionId: session.id,
        role: "USER",
        question: "What is the top sales region?",
        content: "What is the top sales region?",
      },
      {
        sessionId: session.id,
        role: "ASSISTANT",
        answer: "West is currently the top region by total sales in the sample.",
        content: "West is currently the top region by total sales in the sample.",
      },
    ],
  });

  console.log("Prisma seed completed successfully.");
}

main()
  .catch((error) => {
    console.error("Prisma seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { createHash } from "crypto";
import { createId } from "@paralleldrive/cuid2";
import { Prisma } from "@file-manage/prisma";
import { prisma } from "../../infra/prisma.js";

type AdminSeed = {
  account: string;
  password: string;
};

/** 两个都空则跳过。只填其中一个视为配置错误。 */
function readAdminSeed(): AdminSeed | null {
  const account = process.env.ADMIN_ACCOUNT?.trim() ?? "";
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!account && !password) return null;
  if (!account || !password) {
    throw new Error("ADMIN_ACCOUNT 与 ADMIN_PASSWORD 需要同时设置");
  }
  return { account, password };
}

function hashPassword(raw: string) {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * 按环境变量创建管理员。账号已存在时不改密码。
 * 未配置时跳过，便于接到已有用户的数据库。
 */
export async function ensureAdminFromEnv(): Promise<void> {
  const seed = readAdminSeed();
  if (!seed) return;

  const existing = await prisma.user.findUnique({
    where: { account: seed.account },
    select: { id: true },
  });
  if (existing) return;

  try {
    await prisma.user.create({
      data: {
        id: createId(),
        account: seed.account,
        password: hashPassword(seed.password),
        displayName: "管理员",
        role: "ADMIN",
        status: "ACTIVE",
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return;
    }
    throw error;
  }

  console.log(`已创建管理员 ${seed.account}`);
}

/**
 * Development seed: creates the first platform administrator and emails them a set-password link
 * (caught by Mailpit at http://localhost:8025). No password is ever printed or stored in plain text.
 *
 * Usage: pnpm db:seed
 */
import nodemailer from 'nodemailer';
import { createPrismaClient } from './client.js';
import { generateToken, INVITE_TTL_HOURS, setPasswordUrl } from './tokens.js';

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

async function main(): Promise<void> {
  const db = createPrismaClient(required('DATABASE_URL'));
  const email = required('PLATFORM_ADMIN_EMAIL').toLowerCase();
  const name = process.env.PLATFORM_ADMIN_NAME ?? 'Platform admin';

  try {
    let admin = await db.user.findUnique({ where: { email } });
    if (admin && admin.status !== 'INVITED') {
      console.log('Platform admin already active — nothing to do.');
      return;
    }
    admin ??= await db.user.create({
      data: { email, name, username: 'admin', isPlatformAdmin: true, status: 'INVITED' },
    });

    const { token, hash } = generateToken();
    await db.$transaction([
      db.authToken.updateMany({ where: { userId: admin.id, usedAt: null }, data: { usedAt: new Date() } }),
      db.authToken.create({
        data: {
          userId: admin.id,
          tokenHash: hash,
          purpose: 'INVITE',
          expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3600_000),
        },
      }),
    ]);

    const transport = nodemailer.createTransport({
      host: required('SMTP_HOST'),
      port: Number(required('SMTP_PORT')),
      secure: false,
    });
    await transport.sendMail({
      from: required('MAIL_FROM'),
      to: email,
      subject: 'دعوة مدير النظام — تعيين كلمة المرور',
      text: `أهلاً ${name}،\n\nاضغط على الرابط لتعيين كلمة المرور (صالح ${INVITE_TTL_HOURS} ساعة):\n${setPasswordUrl(required('APP_ORIGIN'), token)}\n`,
    });
    console.log(`Platform admin invite sent to ${email} — open Mailpit (http://localhost:8025).`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

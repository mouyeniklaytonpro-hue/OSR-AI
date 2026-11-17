import "server-only";

import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";

interface EmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

interface SmtpError {
  code?: unknown;
  command?: unknown;
  response?: unknown;
  responseCode?: unknown;
}

function redactSecrets(value: string, secrets: string[]): string {
  return secrets.reduce(
    (result, secret) => result.split(secret).join("[REDACTED]"),
    value,
  );
}

function logSmtpFailure(
  stage: string,
  failure: unknown,
  secrets: string[],
): void {
  const details =
    typeof failure === "object" && failure !== null
      ? (failure as SmtpError)
      : {};
  const code =
    typeof details.code === "string" &&
    /^[a-z0-9_-]{1,40}$/i.test(details.code)
      ? redactSecrets(details.code, secrets)
      : undefined;
  const responseCode =
    typeof details.responseCode === "number" &&
    Number.isInteger(details.responseCode)
      ? details.responseCode
      : typeof details.responseCode === "string" &&
          /^\d{3}$/.test(details.responseCode)
        ? Number(details.responseCode)
        : undefined;
  const command =
    typeof details.command === "string"
      ? details.command.trim().split(/\s+/, 1)[0].toUpperCase()
      : undefined;
  const response =
    typeof details.response === "string"
      ? redactSecrets(details.response, secrets)
          .replace(/[\r\n\t]+/g, " ")
          .slice(0, 500)
      : undefined;

  console.error("[smtp] email operation failed", {
    stage,
    code,
    responseCode,
    command,
    response,
  });
}

function createSmtpTransport() {
  const host = process.env.SMTP_HOST;
  const from = process.env.SMTP_FROM;
  const port = Number(process.env.SMTP_PORT ?? "587");
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;
  const secrets = [user, pass].filter(
    (secret): secret is string => Boolean(secret),
  );

  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535) {
    logSmtpFailure(
      "smtp_config",
      { code: "SMTP_CONFIGURATION_ERROR" },
      secrets,
    );
    throw new Error("SMTP_HOST, SMTP_PORT, and SMTP_FROM must be configured.");
  }
  if ((user && !pass) || (!user && pass)) {
    logSmtpFailure(
      "smtp_config",
      { code: "SMTP_CONFIGURATION_ERROR" },
      secrets,
    );
    throw new Error("SMTP_USER and SMTP_PASSWORD must be configured together.");
  }

  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  return { transport, from, secrets };
}

type SmtpTransport = Transporter<
  SMTPTransport.SentMessageInfo,
  SMTPTransport.Options
>;

async function verifyTransport(
  transport: SmtpTransport,
  secrets: string[],
): Promise<void> {
  try {
    await transport.verify();
  } catch (error) {
    logSmtpFailure("smtp_verify", error, secrets);
    throw error;
  }
}

export async function verifySmtpConnection(): Promise<void> {
  const { transport, secrets } = createSmtpTransport();
  try {
    await verifyTransport(transport, secrets);
  } finally {
    transport.close();
  }
}

export async function sendApplicationEmail(message: EmailInput): Promise<void> {
  const { transport, from, secrets } = createSmtpTransport();
  try {
    await verifyTransport(transport, secrets);

    let result: SMTPTransport.SentMessageInfo;
    try {
      result = await transport.sendMail({
        from,
        ...message,
      });
    } catch (error) {
      logSmtpFailure("smtp_send", error, secrets);
      throw error;
    }

    if (result.accepted.length === 0) {
      const failure = {
        code: "SMTP_RECIPIENT_NOT_ACCEPTED",
        response: result.response,
      };
      logSmtpFailure("smtp_send", failure, secrets);
      throw new Error("SMTP did not accept the email recipient.");
    }
  } finally {
    transport.close();
  }
}

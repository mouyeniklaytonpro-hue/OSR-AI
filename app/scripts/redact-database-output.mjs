export function redactDatabaseOutput(output, env = process.env) {
  let safe = output.replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, "[REDACTED DATABASE URL]");
  const sensitiveValues = Object.entries(env)
    .filter(([name, value]) =>
      value &&
      value.length >= 4 &&
      /(DATABASE_URL|PASSWORD|SECRET|TOKEN|API_KEY|PRIVATE_KEY)/i.test(name)
    )
    .map(([, value]) => value);
  for (const value of sensitiveValues) safe = safe.replaceAll(value, "[REDACTED]");
  return safe;
}

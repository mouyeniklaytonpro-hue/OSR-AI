const supportedCommands = new Set(["generate", "check", "migrate"]);
const forbiddenOptions = new Set([
  "-c",
  "--config",
  "--config-path",
  "--configPath",
  "--url",
  "--dialect",
  "--schema",
  "--out",
]);

export function validateDrizzleCommand(command, args = []) {
  if (!supportedCommands.has(command)) {
    throw new Error("Database target blocked: Drizzle command is not permitted.");
  }
  if (
    args.some((argument) =>
      forbiddenOptions.has(argument) ||
      [...forbiddenOptions].some((option) => argument.startsWith(`${option}=`))
    )
  ) {
    throw new Error("Database target blocked: Drizzle configuration overrides are not permitted.");
  }
  if (args.length) {
    throw new Error("Database target blocked: Drizzle CLI options are not permitted.");
  }
}

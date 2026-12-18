declare const process: {
  env: Record<string, string | undefined>;
  loadEnvFile?(path?: string): void;
};

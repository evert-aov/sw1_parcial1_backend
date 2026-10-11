export const isSqliteFamily = (): boolean => {
  const dbType = (process.env.DB_TYPE || '').toLowerCase().trim();
  return ['sqlite', 'better-sqlite3', 'sqljs'].includes(dbType);
};

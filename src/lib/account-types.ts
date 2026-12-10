export type GamezAccountRole = "admin" | "developer" | "player";
export type SelfServiceRole = Exclude<GamezAccountRole, "admin">;

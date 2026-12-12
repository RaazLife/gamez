export type GamezAccountRole = "admin" | "developer" | "affiliate" | "player";
export type SelfServiceRole = Exclude<GamezAccountRole, "admin">;

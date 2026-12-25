export declare const LAUNCH_TTL: number
export declare function same(a: unknown, b: unknown): boolean
export declare function workspaceId(key: Buffer): string
export declare function createLaunchCode(key: Buffer, now?: number): string
export declare function readLaunchCode(key: Buffer, code: unknown): number | null
export declare function mcpToken(key: Buffer, salt: string): string
export declare function secretFile(home: string): string
export declare function accessFile(home: string): string
export declare function readKey(home: string): Buffer | null
export declare function readMcpToken(home: string): string

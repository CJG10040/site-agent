// devServer.mjs 의 타입 (vite.config.ts 타입 검사용)
import type { Plugin } from 'vite'

export declare const RAW_FOLDERS: string[]
export declare function devPort(fallback: number): { port: number; strictPort: boolean }
export declare function rawDataDir(root: string): string
export declare function rawDataDev(): Plugin
export declare function devWatchIgnored(root?: string): (string | ((p: string) => boolean))[]

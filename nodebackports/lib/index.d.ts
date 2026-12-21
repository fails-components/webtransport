export declare const primordials: Record<string, any>

export declare const drainableProtocol: unique symbol

export declare function isUint8Array(value: unknown): value is Uint8Array

export interface WriterAdapter {
  setDrainCallback: (cb: () => void) => void
  setStopSendingCallback: (cb: (reason?: any) => void) => void
  writeDesiredSize: () => number
  writeEnded: () => boolean
  writeChunks: (chunks: Uint8Array[]) => boolean | undefined
  resetStream: (error?: any) => void
  endWrite: () => void
  nonWritableStream: () => boolean
  initStreamingSource: () => void
}

export interface BackportWriter {
  readonly canWrite: boolean | null
  writeSync(chunk: Uint8Array): boolean
  write(chunk: Uint8Array, options?: { signal?: AbortSignal }): Promise<void>
  writevSync(chunks: Uint8Array[]): boolean
  writev(chunks: Uint8Array[], options?: { signal?: AbortSignal }): Promise<void>
  endSync(): number
  end(options?: { signal?: AbortSignal }): Promise<number>
  fail(reason?: any): void
  [drainableProtocol](): Promise<boolean> | null
}

export declare function getWriter(obj: WriterAdapter): BackportWriter

export declare function validateBoolean(
  value: unknown,
  name: string
): asserts value is boolean

export declare function validateDictionary(
  value: unknown,
  name: string
): void

export declare function validateInteger(
  value: unknown,
  name: string,
  min?: number,
  max?: number
): asserts value is number

export declare function validateNumber(
  value: unknown,
  name: string,
  min?: number,
  max?: number
): asserts value is number

export declare function validateObject(
  value: unknown,
  name: string,
  options?: number
): void

export declare function validateOneOf<T>(
  value: unknown,
  name: string,
  oneOf: readonly T[]
): asserts value is T

export declare function validateFunction(
  value: unknown,
  name: string
): asserts value is Function

export declare function validateString(
  value: unknown,
  name: string
): asserts value is string

export declare const codes: Record<string, any>

export interface TimerSnapshot {
  remainingMs: number
  durationMs: number
  paused: boolean
}

export interface TimerScheduler {
  setInterval(callback: () => void, delayMs: number): unknown
  clearInterval(handle: unknown): void
}

const browserScheduler: TimerScheduler = {
  setInterval: (callback, delayMs) => setInterval(callback, delayMs),
  clearInterval: handle => clearInterval(handle as ReturnType<typeof setInterval>),
}

export class DeadlineTimer {
  private deadline = 0
  private duration = 0
  private remaining = 0
  private interval: unknown
  private generation = 0
  private paused = false
  private onTick: (snapshot: TimerSnapshot) => void = () => undefined
  private onExpire: () => void = () => undefined

  constructor(
    private readonly now: () => number = Date.now,
    private readonly scheduler: TimerScheduler = browserScheduler
  ) {}

  start(durationMs: number, onExpire: () => void, onTick: (snapshot: TimerSnapshot) => void = () => undefined): void {
    this.cancel()
    this.duration = durationMs
    this.remaining = durationMs
    this.paused = false
    this.onExpire = onExpire
    this.onTick = onTick
    this.deadline = this.now() + durationMs
    const token = this.generation
    this.interval = this.scheduler.setInterval(() => this.update(token), 100)
    this.emit()
  }

  pause(): void {
    if (this.interval === undefined || this.paused) return
    this.remaining = Math.max(0, this.deadline - this.now())
    if (this.remaining <= 0) {
      this.scheduler.clearInterval(this.interval)
      this.interval = undefined
      this.generation += 1
      this.onExpire()
      return
    }
    this.paused = true
    this.scheduler.clearInterval(this.interval)
    this.interval = undefined
    this.emit()
  }

  resume(): void {
    if (!this.paused || this.remaining <= 0) return
    this.paused = false
    this.deadline = this.now() + this.remaining
    const token = this.generation
    this.interval = this.scheduler.setInterval(() => this.update(token), 100)
    this.emit()
  }

  cancel(): void {
    this.generation += 1
    if (this.interval !== undefined) this.scheduler.clearInterval(this.interval)
    this.interval = undefined
    this.paused = false
    this.remaining = 0
    this.duration = 0
  }

  snapshot(): TimerSnapshot {
    const remainingMs = this.paused
      ? this.remaining
      : this.interval !== undefined
        ? Math.max(0, this.deadline - this.now())
        : 0
    return { remainingMs, durationMs: this.duration, paused: this.paused }
  }

  private update(token: number): void {
    if (token !== this.generation || this.interval === undefined) return
    this.remaining = Math.max(0, this.deadline - this.now())
    this.emit()
    if (this.remaining <= 0) {
      this.scheduler.clearInterval(this.interval)
      this.interval = undefined
      this.paused = false
      this.generation += 1
      this.onExpire()
    }
  }

  private emit(): void {
    this.onTick(this.snapshot())
  }
}

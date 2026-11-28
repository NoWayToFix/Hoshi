export type Disposer = () => void
export type EventListener = (...args: any[]) => void
export type disposer = Disposer
export type eventListener = EventListener

export class EventEmitter {
  protected _events: Record<string | symbol, EventListener[]> = {}

  on(event: string | symbol, listener: EventListener): this {
    if (!this._events[event]) {
      this._events[event] = []
    }
    this._events[event].push(listener)
    return this
  }

  off(event: string | symbol, listener: EventListener): this {
    if (!this._events[event]) return this
    this._events[event] = this._events[event].filter((l) => l !== listener)
    return this
  }

  once(event: string | symbol, listener: EventListener): this {
    const onceListener: EventListener = (...args) => {
      this.off(event, onceListener)
      listener(...args)
    }
    return this.on(event, onceListener)
  }

  emit(event: string | symbol, ...args: any[]): boolean {
    if (!this._events[event]) return false
    const listeners = [...this._events[event]]
    listeners.forEach((listener) => {
      try {
        listener(...args)
      } catch (err) {
        console.error(`Error in event listener for [${String(event)}]:`, err)
      }
    })
    return true
  }

  removeAllListeners(event?: string | symbol): this {
    if (event) {
      delete this._events[event]
    } else {
      this._events = {}
    }
    return this
  }
}

export class Context extends EventEmitter {
  private _disposables: Disposer[] = []

  constructor() {
    super()
  }

  effect(callback: Disposer): Disposer {
    this._disposables.push(callback)
    return () => {
      const index = this._disposables.indexOf(callback)
      if (index >= 0) {
        this._disposables.splice(index, 1)
        try {
          callback()
        } catch (e) {
          console.error("Error executing disposable callback:", e)
        }
      }
    }
  }

  on(event: string | symbol, listener: EventListener): this {
    super.on(event, listener)
    this.effect(() => {
      super.off(event, listener)
    })
    return this
  }

  once(event: string | symbol, listener: EventListener): this {
    const onceListener: EventListener = (...args) => {
      this.off(event, onceListener)
      listener(...args)
    }
    super.on(event, onceListener)
    this.effect(() => {
      super.off(event, onceListener)
    })
    return this
  }

  dispose() {
    this.emit("dispose")
    while (this._disposables.length) {
      const dispose = this._disposables.pop()
      try {
        if (dispose) dispose()
      } catch (e) {
        console.error("Error during Context disposal:", e)
      }
    }
    this.removeAllListeners()
  }

  extend(): Context {
    const child = new Context()
    const disposeChild = this.effect(() => child.dispose())
    child.on("dispose", disposeChild)
    Object.setPrototypeOf(child, this)
    return child
  }
}

export abstract class Service {
  constructor(
    protected ctx: Context,
    name: string
  ) {
    if ((ctx as any)[name]) {
      console.warn(`Service "${name}" already exists on context. Overwriting.`)
    }
    ;(ctx as any)[name] = this

    ctx.effect(() => {
      if ((ctx as any)[name] === this) {
        delete (ctx as any)[name]
      }
    })
  }
}

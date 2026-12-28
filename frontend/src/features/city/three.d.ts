/** three.js 에서 경비원에 쓰는 것만 적은 타입 */
type Axis = { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown }

declare class Node3D {
  position: Axis
  rotation: Axis
  scale: Axis & { setScalar(value: number): unknown }
  visible: boolean
  children: Node3D[]
  add(...children: Node3D[]): this
  clone(): this
}
declare class Shape {
  dispose(): void
}
declare class Paint {
  color: { setHex(hex: number): unknown }
  constructor(options: { color: number })
  dispose(): void
}
declare class Dot {
  constructor(x: number, y: number)
}
declare class Lens extends Node3D {
  constructor(left: number, right: number, top: number, bottom: number, near: number, far: number)
}

export type { Node3D, Paint, Shape }

declare const THREE: {
  Renderer: new (options: {
    canvas: HTMLCanvasElement
    context: WebGL2RenderingContext
    alpha: boolean
    antialias: boolean
  }) => {
    setSize(width: number, height: number, style: boolean): void
    render(scene: Node3D, camera: Lens): void
    dispose(): void
    forceContextLoss(): void
  }
  Scene: new () => Node3D
  Camera: typeof Lens
  Group: new () => Node3D
  Mesh: new (shape: Shape, paint: Paint) => Node3D
  Material: typeof Paint
  SkyLight: new (sky: number, ground: number, strength: number) => Node3D
  SunLight: new (color: number, strength: number) => Node3D
  Sphere: new (radius: number, across: number, down: number) => Shape
  Cylinder: new (top: number, bottom: number, height: number, sides: number) => Shape
  Capsule: new (radius: number, length: number, cap: number, sides: number) => Shape
  Lathe: new (points: Dot[], sides: number) => Shape
  Torus: new (radius: number, tube: number, sides: number, around: number) => Shape
  Box: new () => Shape
  Point: typeof Dot
}
export default THREE

/**
 * Damped spring solver ported from the original PRISM-HOLO-Pack implementation
 * (`src/main.js:356-381`), using semi-implicit Euler integration with bounded
 * substeps (`dt <= 0.05s`, substep `<= 1/240s`).
 *
 * Pure TypeScript module: zero dependency on `cc`, `DOM`, or `window`.
 */

export class SpringValue {
    public x: number;
    public to: number;
    public v: number;
    public k = 0;
    public c = 0;

    constructor(initial = 0, response = 0.5, bounce = 0) {
        this.x = initial;
        this.to = initial;
        this.v = 0;
        this.configure(response, bounce);
    }

    public configure(response: number, bounce = 0): this {
        const safeResponse = Math.max(1e-4, response);
        const omega = (2 * Math.PI) / safeResponse;
        this.k = omega * omega;
        this.c = (4 * Math.PI * (1 - bounce)) / safeResponse;
        return this;
    }

    public step(dt: number): void {
        this.v += (this.k * (this.to - this.x) - this.c * this.v) * dt;
        this.x += this.v * dt;
    }

    public reset(value = 0): void {
        this.x = value;
        this.to = value;
        this.v = 0;
    }
}

export type SpringGroup<T extends Record<string, number>> = {
    [K in keyof T]: SpringValue;
};

export function createSpringGroup<T extends Record<string, number>>(
    initObj: T,
    response = 0.5,
    bounce = 0,
): SpringGroup<T> {
    const out = {} as SpringGroup<T>;
    for (const key of Object.keys(initObj) as Array<keyof T>) {
        out[key] = new SpringValue(initObj[key], response, bounce);
    }
    return out;
}

/**
 * Advances a list of springs using the original 240Hz substep rule
 * (`main.js:2018, 2078-2082`): clamp frame `dt` to 0.05s, then divide into
 * substeps of at most 1/240s.
 */
export function stepSprings(
    springs: readonly SpringValue[],
    dt: number,
    maxDt = 0.05,
    substepRate = 240,
): number {
    if (!Number.isFinite(dt) || dt <= 0) {
        return 0;
    }
    const clampedDt = Math.min(maxDt, dt);
    const substeps = Math.max(1, Math.ceil(clampedDt * substepRate));
    const subDt = clampedDt / substeps;
    for (let s = 0; s < substeps; s++) {
        for (let i = 0; i < springs.length; i++) {
            springs[i].step(subDt);
        }
    }
    return clampedDt;
}

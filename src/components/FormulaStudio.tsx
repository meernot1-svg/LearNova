import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Search, WifiOff } from 'lucide-react';

type FormulaSubject = 'physics' | 'chemistry' | 'math' | 'electrical';

interface UnitOption {
  label: string;
  toSi: (v: number) => number;
  fromSi: (v: number) => number;
}

interface FormulaVariable {
  key: string;
  symbol: string;
  name: string;
  defaultVal: number;
  siUnit: string;
  units: UnitOption[];
}

interface FormulaCardDef {
  id: string;
  subject: FormulaSubject;
  title: string;
  equationDisplay: string;
  tip: string;
  variables: FormulaVariable[];
  solve: (solveKey: string, siValues: Record<string, number>) => {
    siResult: number;
    steps: string[];
  };
}

const u = (label: string, factor: number): UnitOption => ({
  label,
  toSi: (v) => v * factor,
  fromSi: (v) => v / factor,
});

const tempUnits: UnitOption[] = [
  { label: 'K', toSi: (v) => v, fromSi: (v) => v },
  { label: '°C', toSi: (v) => v + 273.15, fromSi: (v) => v - 273.15 },
];

const lengthUnits: UnitOption[] = [u('m', 1), u('cm', 0.01), u('mm', 0.001), u('km', 1000)];
const massUnits: UnitOption[] = [u('kg', 1), u('g', 0.001)];
const timeUnits: UnitOption[] = [u('s', 1), u('min', 60), u('hr', 3600)];
const speedUnits: UnitOption[] = [u('m/s', 1), u('km/h', 1 / 3.6)];
const forceUnits: UnitOption[] = [u('N', 1), u('kN', 1000)];
const energyUnits: UnitOption[] = [u('J', 1), u('kJ', 1000)];
const pressureUnits: UnitOption[] = [u('Pa', 1), u('kPa', 1000), u('atm', 101325)];
const volumeM3Units: UnitOption[] = [u('m³', 1), u('L', 0.001)];
const volumeLUnits: UnitOption[] = [u('L', 1), u('mL', 0.001)];
const voltUnits: UnitOption[] = [u('V', 1), u('mV', 0.001), u('kV', 1000)];
const ampUnits: UnitOption[] = [u('A', 1), u('mA', 0.001)];
const ohmUnits: UnitOption[] = [u('Ω', 1), u('kΩ', 1000)];
const wattUnits: UnitOption[] = [u('W', 1), u('kW', 1000)];
const freqUnits: UnitOption[] = [u('Hz', 1), u('kHz', 1000), u('MHz', 1_000_000)];
const noUnits = (label = ''): UnitOption[] => [{ label: label || 'unit', toSi: (v) => v, fromSi: (v) => v }];

function fmt(n: number): string {
  if (!Number.isFinite(n)) return 'Undefined';
  if (Math.abs(n) >= 1e6 || (Math.abs(n) > 0 && Math.abs(n) < 1e-3)) {
    return n.toExponential(4);
  }
  return Number(n.toFixed(4)).toString();
}

const FORMULAS: FormulaCardDef[] = [
  // PHYSICS
  {
    id: 'newton-2nd',
    subject: 'physics',
    title: "Newton's Second Law",
    equationDisplay: 'F = m × a',
    tip: 'Always convert mass to kg before finding force in Newtons.',
    variables: [
      { key: 'F', symbol: 'F', name: 'Force', defaultVal: 20, siUnit: 'N', units: forceUnits },
      { key: 'm', symbol: 'm', name: 'Mass', defaultVal: 4, siUnit: 'kg', units: massUnits },
      { key: 'a', symbol: 'a', name: 'Acceleration', defaultVal: 5, siUnit: 'm/s²', units: noUnits('m/s²') },
    ],
    solve: (k, v) => {
      if (k === 'F') {
        const res = v.m * v.a;
        return { siResult: res, steps: [`F = m × a`, `F = ${fmt(v.m)} kg × ${fmt(v.a)} m/s²`, `F = ${fmt(res)} N`] };
      }
      if (k === 'm') {
        const res = v.F / v.a;
        return { siResult: res, steps: [`m = F / a`, `m = ${fmt(v.F)} N / ${fmt(v.a)} m/s²`, `m = ${fmt(res)} kg`] };
      }
      const res = v.F / v.m;
      return { siResult: res, steps: [`a = F / m`, `a = ${fmt(v.F)} N / ${fmt(v.m)} kg`, `a = ${fmt(res)} m/s²`] };
    },
  },
  {
    id: 'kinematics-v',
    subject: 'physics',
    title: 'First Equation of Motion',
    equationDisplay: 'v = u + a × t',
    tip: 'Use negative acceleration (a < 0) when an object slows down.',
    variables: [
      { key: 'v', symbol: 'v', name: 'Final Velocity', defaultVal: 25, siUnit: 'm/s', units: speedUnits },
      { key: 'u', symbol: 'u', name: 'Initial Velocity', defaultVal: 5, siUnit: 'm/s', units: speedUnits },
      { key: 'a', symbol: 'a', name: 'Acceleration', defaultVal: 4, siUnit: 'm/s²', units: noUnits('m/s²') },
      { key: 't', symbol: 't', name: 'Time', defaultVal: 5, siUnit: 's', units: timeUnits },
    ],
    solve: (k, v) => {
      if (k === 'v') {
        const res = v.u + v.a * v.t;
        return { siResult: res, steps: [`v = u + a×t`, `v = ${fmt(v.u)} + (${fmt(v.a)} × ${fmt(v.t)})`, `v = ${fmt(res)} m/s`] };
      }
      if (k === 'u') {
        const res = v.v - v.a * v.t;
        return { siResult: res, steps: [`u = v - a×t`, `u = ${fmt(v.v)} - (${fmt(v.a)} × ${fmt(v.t)})`, `u = ${fmt(res)} m/s`] };
      }
      if (k === 'a') {
        const res = (v.v - v.u) / v.t;
        return { siResult: res, steps: [`a = (v - u) / t`, `a = (${fmt(v.v)} - ${fmt(v.u)}) / ${fmt(v.t)}`, `a = ${fmt(res)} m/s²`] };
      }
      const res = (v.v - v.u) / v.a;
      return { siResult: res, steps: [`t = (v - u) / a`, `t = (${fmt(v.v)} - ${fmt(v.u)}) / ${fmt(v.a)}`, `t = ${fmt(res)} s`] };
    },
  },
  {
    id: 'kinetic-energy',
    subject: 'physics',
    title: 'Kinetic Energy',
    equationDisplay: 'KE = ½ × m × v²',
    tip: 'Doubling speed increases Kinetic Energy by 4 times.',
    variables: [
      { key: 'KE', symbol: 'KE', name: 'Kinetic Energy', defaultVal: 200, siUnit: 'J', units: energyUnits },
      { key: 'm', symbol: 'm', name: 'Mass', defaultVal: 4, siUnit: 'kg', units: massUnits },
      { key: 'v', symbol: 'v', name: 'Speed', defaultVal: 10, siUnit: 'm/s', units: speedUnits },
    ],
    solve: (k, v) => {
      if (k === 'KE') {
        const res = 0.5 * v.m * v.v * v.v;
        return { siResult: res, steps: [`KE = 0.5 × m × v²`, `KE = 0.5 × ${fmt(v.m)} × (${fmt(v.v)})²`, `KE = ${fmt(res)} J`] };
      }
      if (k === 'm') {
        const res = (2 * v.KE) / (v.v * v.v);
        return { siResult: res, steps: [`m = (2 × KE) / v²`, `m = (2 × ${fmt(v.KE)}) / (${fmt(v.v)})²`, `m = ${fmt(res)} kg`] };
      }
      const res = Math.sqrt((2 * v.KE) / v.m);
      return { siResult: res, steps: [`v = √((2 × KE) / m)`, `v = √(${fmt(2 * v.KE)} / ${fmt(v.m)})`, `v = ${fmt(res)} m/s`] };
    },
  },
  {
    id: 'wave-speed',
    subject: 'physics',
    title: 'Wave Speed Equation',
    equationDisplay: 'v = f × λ',
    tip: 'Convert wavelength from cm/mm to meters and MHz/kHz to Hz.',
    variables: [
      { key: 'v', symbol: 'v', name: 'Wave Speed', defaultVal: 340, siUnit: 'm/s', units: speedUnits },
      { key: 'f', symbol: 'f', name: 'Frequency', defaultVal: 170, siUnit: 'Hz', units: freqUnits },
      { key: 'lam', symbol: 'λ', name: 'Wavelength', defaultVal: 2, siUnit: 'm', units: lengthUnits },
    ],
    solve: (k, v) => {
      if (k === 'v') {
        const res = v.f * v.lam;
        return { siResult: res, steps: [`v = f × λ`, `v = ${fmt(v.f)} Hz × ${fmt(v.lam)} m`, `v = ${fmt(res)} m/s`] };
      }
      if (k === 'f') {
        const res = v.v / v.lam;
        return { siResult: res, steps: [`f = v / λ`, `f = ${fmt(v.v)} / ${fmt(v.lam)}`, `f = ${fmt(res)} Hz`] };
      }
      const res = v.v / v.f;
      return { siResult: res, steps: [`λ = v / f`, `λ = ${fmt(v.v)} / ${fmt(v.f)}`, `λ = ${fmt(res)} m`] };
    },
  },
  {
    id: 'pendulum',
    subject: 'physics',
    title: 'Simple Pendulum Period',
    equationDisplay: 'T = 2π × √(L / g)',
    tip: 'Pendulum time period depends on length L and gravity g — not bob mass.',
    variables: [
      { key: 'T', symbol: 'T', name: 'Time Period', defaultVal: 2.007, siUnit: 's', units: timeUnits },
      { key: 'L', symbol: 'L', name: 'Length', defaultVal: 1, siUnit: 'm', units: lengthUnits },
      { key: 'g', symbol: 'g', name: 'Gravity', defaultVal: 9.8, siUnit: 'm/s²', units: noUnits('m/s²') },
    ],
    solve: (k, v) => {
      if (k === 'T') {
        const res = 2 * Math.PI * Math.sqrt(v.L / v.g);
        return { siResult: res, steps: [`T = 2π × √(L / g)`, `T = 2π × √(${fmt(v.L)} / ${fmt(v.g)})`, `T = ${fmt(res)} s`] };
      }
      if (k === 'L') {
        const res = v.g * Math.pow(v.T / (2 * Math.PI), 2);
        return { siResult: res, steps: [`L = g × (T / 2π)²`, `L = ${fmt(v.g)} × (${fmt(v.T)} / 6.2832)²`, `L = ${fmt(res)} m`] };
      }
      const res = (4 * Math.PI * Math.PI * v.L) / (v.T * v.T);
      return { siResult: res, steps: [`g = 4π²L / T²`, `g = 4π² × ${fmt(v.L)} / (${fmt(v.T)})²`, `g = ${fmt(res)} m/s²`] };
    },
  },
  {
    id: 'potential-energy',
    subject: 'physics',
    title: 'Gravitational Potential Energy',
    equationDisplay: 'PE = m × g × h',
    tip: 'Measure height h vertically above the reference ground level in meters.',
    variables: [
      { key: 'PE', symbol: 'PE', name: 'Potential Energy', defaultVal: 490, siUnit: 'J', units: energyUnits },
      { key: 'm', symbol: 'm', name: 'Mass', defaultVal: 5, siUnit: 'kg', units: massUnits },
      { key: 'g', symbol: 'g', name: 'Gravity', defaultVal: 9.8, siUnit: 'm/s²', units: noUnits('m/s²') },
      { key: 'h', symbol: 'h', name: 'Height', defaultVal: 10, siUnit: 'm', units: lengthUnits },
    ],
    solve: (k, v) => {
      if (k === 'PE') {
        const res = v.m * v.g * v.h;
        return { siResult: res, steps: [`PE = m × g × h`, `PE = ${fmt(v.m)} × ${fmt(v.g)} × ${fmt(v.h)}`, `PE = ${fmt(res)} J`] };
      }
      if (k === 'm') {
        const res = v.PE / (v.g * v.h);
        return { siResult: res, steps: [`m = PE / (g × h)`, `m = ${fmt(v.PE)} / (${fmt(v.g)} × ${fmt(v.h)})`, `m = ${fmt(res)} kg`] };
      }
      if (k === 'g') {
        const res = v.PE / (v.m * v.h);
        return { siResult: res, steps: [`g = PE / (m × h)`, `g = ${fmt(v.PE)} / (${fmt(v.m)} × ${fmt(v.h)})`, `g = ${fmt(res)} m/s²`] };
      }
      const res = v.PE / (v.m * v.g);
      return { siResult: res, steps: [`h = PE / (m × g)`, `h = ${fmt(v.PE)} / (${fmt(v.m)} × ${fmt(v.g)})`, `h = ${fmt(res)} m`] };
    },
  },

  // ELECTRICAL ENGINEERING
  {
    id: 'ohms-law',
    subject: 'electrical',
    title: "Ohm's Law",
    equationDisplay: 'V = I × R',
    tip: 'Watch out for mA and kΩ — convert mA to A and kΩ to Ω first.',
    variables: [
      { key: 'V', symbol: 'V', name: 'Voltage', defaultVal: 12, siUnit: 'V', units: voltUnits },
      { key: 'I', symbol: 'I', name: 'Current', defaultVal: 2, siUnit: 'A', units: ampUnits },
      { key: 'R', symbol: 'R', name: 'Resistance', defaultVal: 6, siUnit: 'Ω', units: ohmUnits },
    ],
    solve: (k, v) => {
      if (k === 'V') {
        const res = v.I * v.R;
        return { siResult: res, steps: [`V = I × R`, `V = ${fmt(v.I)} A × ${fmt(v.R)} Ω`, `V = ${fmt(res)} V`] };
      }
      if (k === 'I') {
        const res = v.V / v.R;
        return { siResult: res, steps: [`I = V / R`, `I = ${fmt(v.V)} V / ${fmt(v.R)} Ω`, `I = ${fmt(res)} A`] };
      }
      const res = v.V / v.I;
      return { siResult: res, steps: [`R = V / I`, `R = ${fmt(v.V)} V / ${fmt(v.I)} A`, `R = ${fmt(res)} Ω`] };
    },
  },
  {
    id: 'electric-power',
    subject: 'electrical',
    title: 'Electric Power',
    equationDisplay: 'P = V × I',
    tip: 'Power in Watts equals Voltage (V) multiplied by Current (A).',
    variables: [
      { key: 'P', symbol: 'P', name: 'Power', defaultVal: 240, siUnit: 'W', units: wattUnits },
      { key: 'V', symbol: 'V', name: 'Voltage', defaultVal: 120, siUnit: 'V', units: voltUnits },
      { key: 'I', symbol: 'I', name: 'Current', defaultVal: 2, siUnit: 'A', units: ampUnits },
    ],
    solve: (k, v) => {
      if (k === 'P') {
        const res = v.V * v.I;
        return { siResult: res, steps: [`P = V × I`, `P = ${fmt(v.V)} V × ${fmt(v.I)} A`, `P = ${fmt(res)} W`] };
      }
      if (k === 'V') {
        const res = v.P / v.I;
        return { siResult: res, steps: [`V = P / I`, `V = ${fmt(v.P)} W / ${fmt(v.I)} A`, `V = ${fmt(res)} V`] };
      }
      const res = v.P / v.V;
      return { siResult: res, steps: [`I = P / V`, `I = ${fmt(v.P)} W / ${fmt(v.V)} V`, `I = ${fmt(res)} A`] };
    },
  },
  {
    id: 'capacitor-energy',
    subject: 'electrical',
    title: 'Capacitor Stored Energy',
    equationDisplay: 'E = ½ × C × V²',
    tip: '1 μF = 10⁻⁶ F. Energy is stored in the electric field between plates.',
    variables: [
      { key: 'E', symbol: 'E', name: 'Energy', defaultVal: 0.05, siUnit: 'J', units: energyUnits },
      { key: 'C', symbol: 'C', name: 'Capacitance', defaultVal: 0.001, siUnit: 'F', units: [u('F', 1), u('mF', 1e-3), u('μF', 1e-6)] },
      { key: 'V', symbol: 'V', name: 'Voltage', defaultVal: 10, siUnit: 'V', units: voltUnits },
    ],
    solve: (k, v) => {
      if (k === 'E') {
        const res = 0.5 * v.C * v.V * v.V;
        return { siResult: res, steps: [`E = 0.5 × C × V²`, `E = 0.5 × ${fmt(v.C)} F × (${fmt(v.V)})²`, `E = ${fmt(res)} J`] };
      }
      if (k === 'C') {
        const res = (2 * v.E) / (v.V * v.V);
        return { siResult: res, steps: [`C = (2 × E) / V²`, `C = (2 × ${fmt(v.E)}) / (${fmt(v.V)})²`, `C = ${fmt(res)} F`] };
      }
      const res = Math.sqrt((2 * v.E) / v.C);
      return { siResult: res, steps: [`V = √((2 × E) / C)`, `V = √(${fmt(2 * v.E)} / ${fmt(v.C)})`, `V = ${fmt(res)} V`] };
    },
  },
  {
    id: 'transformer-turns',
    subject: 'electrical',
    title: 'Ideal Transformer Ratio',
    equationDisplay: 'Vs / Vp = Ns / Np',
    tip: 'Step-up transformers have Ns > Np; step-down have Ns < Np.',
    variables: [
      { key: 'Vs', symbol: 'Vs', name: 'Secondary Voltage', defaultVal: 12, siUnit: 'V', units: voltUnits },
      { key: 'Vp', symbol: 'Vp', name: 'Primary Voltage', defaultVal: 240, siUnit: 'V', units: voltUnits },
      { key: 'Ns', symbol: 'Ns', name: 'Secondary Turns', defaultVal: 50, siUnit: 'turns', units: noUnits('turns') },
      { key: 'Np', symbol: 'Np', name: 'Primary Turns', defaultVal: 1000, siUnit: 'turns', units: noUnits('turns') },
    ],
    solve: (k, v) => {
      if (k === 'Vs') {
        const res = v.Vp * (v.Ns / v.Np);
        return { siResult: res, steps: [`Vs = Vp × (Ns / Np)`, `Vs = ${fmt(v.Vp)} × (${fmt(v.Ns)} / ${fmt(v.Np)})`, `Vs = ${fmt(res)} V`] };
      }
      if (k === 'Vp') {
        const res = v.Vs * (v.Np / v.Ns);
        return { siResult: res, steps: [`Vp = Vs × (Np / Ns)`, `Vp = ${fmt(v.Vs)} × (${fmt(v.Np)} / ${fmt(v.Ns)})`, `Vp = ${fmt(res)} V`] };
      }
      if (k === 'Ns') {
        const res = v.Np * (v.Vs / v.Vp);
        return { siResult: res, steps: [`Ns = Np × (Vs / Vp)`, `Ns = ${fmt(v.Np)} × (${fmt(v.Vs)} / ${fmt(v.Vp)})`, `Ns = ${fmt(res)} turns`] };
      }
      const res = v.Ns * (v.Vp / v.Vs);
      return { siResult: res, steps: [`Np = Ns × (Vp / Vs)`, `Np = ${fmt(v.Ns)} × (${fmt(v.Vp)} / ${fmt(v.Vs)})`, `Np = ${fmt(res)} turns`] };
    },
  },

  // CHEMISTRY
  {
    id: 'ideal-gas',
    subject: 'chemistry',
    title: 'Ideal Gas Law',
    equationDisplay: 'P × V = n × R × T',
    tip: 'In SI units (Pa, m³, K), R = 8.314 J/(mol·K). Always add 273.15 to °C!',
    variables: [
      { key: 'P', symbol: 'P', name: 'Pressure', defaultVal: 101325, siUnit: 'Pa', units: pressureUnits },
      { key: 'V', symbol: 'V', name: 'Volume', defaultVal: 0.0224, siUnit: 'm³', units: volumeM3Units },
      { key: 'n', symbol: 'n', name: 'Moles', defaultVal: 1, siUnit: 'mol', units: noUnits('mol') },
      { key: 'T', symbol: 'T', name: 'Temperature', defaultVal: 273.15, siUnit: 'K', units: tempUnits },
    ],
    solve: (k, v) => {
      const R = 8.314;
      if (k === 'P') {
        const res = (v.n * R * v.T) / v.V;
        return { siResult: res, steps: [`P = (n × R × T) / V`, `P = (${fmt(v.n)} × 8.314 × ${fmt(v.T)} K) / ${fmt(v.V)} m³`, `P = ${fmt(res)} Pa`] };
      }
      if (k === 'V') {
        const res = (v.n * R * v.T) / v.P;
        return { siResult: res, steps: [`V = (n × R × T) / P`, `V = (${fmt(v.n)} × 8.314 × ${fmt(v.T)} K) / ${fmt(v.P)} Pa`, `V = ${fmt(res)} m³`] };
      }
      if (k === 'n') {
        const res = (v.P * v.V) / (R * v.T);
        return { siResult: res, steps: [`n = (P × V) / (R × T)`, `n = (${fmt(v.P)} × ${fmt(v.V)}) / (8.314 × ${fmt(v.T)})`, `n = ${fmt(res)} mol`] };
      }
      const res = (v.P * v.V) / (v.n * R);
      return { siResult: res, steps: [`T = (P × V) / (n × R)`, `T = (${fmt(v.P)} × ${fmt(v.V)}) / (${fmt(v.n)} × 8.314)`, `T = ${fmt(res)} K`] };
    },
  },
  {
    id: 'molarity',
    subject: 'chemistry',
    title: 'Molarity (Concentration)',
    equationDisplay: 'M = n / V',
    tip: 'Convert solution volume from mL to Liters (L) by dividing by 1000.',
    variables: [
      { key: 'M', symbol: 'M', name: 'Molarity', defaultVal: 0.5, siUnit: 'mol/L', units: noUnits('mol/L') },
      { key: 'n', symbol: 'n', name: 'Moles of Solute', defaultVal: 0.25, siUnit: 'mol', units: noUnits('mol') },
      { key: 'V', symbol: 'V', name: 'Solution Volume', defaultVal: 0.5, siUnit: 'L', units: volumeLUnits },
    ],
    solve: (k, v) => {
      if (k === 'M') {
        const res = v.n / v.V;
        return { siResult: res, steps: [`M = n / V`, `M = ${fmt(v.n)} mol / ${fmt(v.V)} L`, `M = ${fmt(res)} mol/L`] };
      }
      if (k === 'n') {
        const res = v.M * v.V;
        return { siResult: res, steps: [`n = M × V`, `n = ${fmt(v.M)} mol/L × ${fmt(v.V)} L`, `n = ${fmt(res)} mol`] };
      }
      const res = v.n / v.M;
      return { siResult: res, steps: [`V = n / M`, `V = ${fmt(v.n)} mol / ${fmt(v.M)} mol/L`, `V = ${fmt(res)} L`] };
    },
  },
  {
    id: 'dilution',
    subject: 'chemistry',
    title: 'Dilution Equation',
    equationDisplay: 'M₁ × V₁ = M₂ × V₂',
    tip: 'Make sure V₁ and V₂ are both in the same volume unit (both L or both mL).',
    variables: [
      { key: 'M1', symbol: 'M₁', name: 'Initial Molarity', defaultVal: 2, siUnit: 'mol/L', units: noUnits('mol/L') },
      { key: 'V1', symbol: 'V₁', name: 'Initial Volume', defaultVal: 0.1, siUnit: 'L', units: volumeLUnits },
      { key: 'M2', symbol: 'M₂', name: 'Final Molarity', defaultVal: 0.5, siUnit: 'mol/L', units: noUnits('mol/L') },
      { key: 'V2', symbol: 'V₂', name: 'Final Volume', defaultVal: 0.4, siUnit: 'L', units: volumeLUnits },
    ],
    solve: (k, v) => {
      if (k === 'M1') {
        const res = (v.M2 * v.V2) / v.V1;
        return { siResult: res, steps: [`M₁ = (M₂ × V₂) / V₁`, `M₁ = (${fmt(v.M2)} × ${fmt(v.V2)}) / ${fmt(v.V1)}`, `M₁ = ${fmt(res)} mol/L`] };
      }
      if (k === 'V1') {
        const res = (v.M2 * v.V2) / v.M1;
        return { siResult: res, steps: [`V₁ = (M₂ × V₂) / M₁`, `V₁ = (${fmt(v.M2)} × ${fmt(v.V2)}) / ${fmt(v.M1)}`, `V₁ = ${fmt(res)} L`] };
      }
      if (k === 'M2') {
        const res = (v.M1 * v.V1) / v.V2;
        return { siResult: res, steps: [`M₂ = (M₁ × V₁) / V₂`, `M₂ = (${fmt(v.M1)} × ${fmt(v.V1)}) / ${fmt(v.V2)}`, `M₂ = ${fmt(res)} mol/L`] };
      }
      const res = (v.M1 * v.V1) / v.M2;
      return { siResult: res, steps: [`V₂ = (M₁ × V₁) / M₂`, `V₂ = (${fmt(v.M1)} × ${fmt(v.V1)}) / ${fmt(v.M2)}`, `V₂ = ${fmt(res)} L`] };
    },
  },
  {
    id: 'density-chem',
    subject: 'chemistry',
    title: 'Density Formula',
    equationDisplay: 'ρ = m / V',
    tip: '1000 kg/m³ = 1 g/cm³ (density of pure water).',
    variables: [
      { key: 'rho', symbol: 'ρ', name: 'Density', defaultVal: 1000, siUnit: 'kg/m³', units: noUnits('kg/m³') },
      { key: 'm', symbol: 'm', name: 'Mass', defaultVal: 5, siUnit: 'kg', units: massUnits },
      { key: 'V', symbol: 'V', name: 'Volume', defaultVal: 0.005, siUnit: 'm³', units: volumeM3Units },
    ],
    solve: (k, v) => {
      if (k === 'rho') {
        const res = v.m / v.V;
        return { siResult: res, steps: [`ρ = m / V`, `ρ = ${fmt(v.m)} kg / ${fmt(v.V)} m³`, `ρ = ${fmt(res)} kg/m³`] };
      }
      if (k === 'm') {
        const res = v.rho * v.V;
        return { siResult: res, steps: [`m = ρ × V`, `m = ${fmt(v.rho)} × ${fmt(v.V)}`, `m = ${fmt(res)} kg`] };
      }
      const res = v.m / v.rho;
      return { siResult: res, steps: [`V = m / ρ`, `V = ${fmt(v.m)} / ${fmt(v.rho)}`, `V = ${fmt(res)} m³`] };
    },
  },

  // MATHEMATICS
  {
    id: 'pythagoras',
    subject: 'math',
    title: 'Pythagorean Theorem',
    equationDisplay: 'c² = a² + b²',
    tip: 'Hypotenuse c must always be strictly larger than legs a and b.',
    variables: [
      { key: 'c', symbol: 'c', name: 'Hypotenuse', defaultVal: 5, siUnit: 'm', units: lengthUnits },
      { key: 'a', symbol: 'a', name: 'Base (a)', defaultVal: 3, siUnit: 'm', units: lengthUnits },
      { key: 'b', symbol: 'b', name: 'Perpendicular (b)', defaultVal: 4, siUnit: 'm', units: lengthUnits },
    ],
    solve: (k, v) => {
      if (k === 'c') {
        const res = Math.sqrt(v.a * v.a + v.b * v.b);
        return { siResult: res, steps: [`c = √(a² + b²)`, `c = √(${fmt(v.a * v.a)} + ${fmt(v.b * v.b)})`, `c = ${fmt(res)} m`] };
      }
      if (k === 'a') {
        const res = Math.sqrt(v.c * v.c - v.b * v.b);
        return { siResult: res, steps: [`a = √(c² - b²)`, `a = √(${fmt(v.c * v.c)} - ${fmt(v.b * v.b)})`, `a = ${fmt(res)} m`] };
      }
      const res = Math.sqrt(v.c * v.c - v.a * v.a);
      return { siResult: res, steps: [`b = √(c² - a²)`, `b = √(${fmt(v.c * v.c)} - ${fmt(v.a * v.a)})`, `b = ${fmt(res)} m`] };
    },
  },
  {
    id: 'circle-area',
    subject: 'math',
    title: 'Area of a Circle',
    equationDisplay: 'A = π × r²',
    tip: 'Remember radius r = diameter / 2 before squaring.',
    variables: [
      { key: 'A', symbol: 'A', name: 'Area', defaultVal: 78.5398, siUnit: 'm²', units: noUnits('m²') },
      { key: 'r', symbol: 'r', name: 'Radius', defaultVal: 5, siUnit: 'm', units: lengthUnits },
    ],
    solve: (k, v) => {
      if (k === 'A') {
        const res = Math.PI * v.r * v.r;
        return { siResult: res, steps: [`A = π × r²`, `A = 3.14159 × (${fmt(v.r)})²`, `A = ${fmt(res)} m²`] };
      }
      const res = Math.sqrt(v.A / Math.PI);
      return { siResult: res, steps: [`r = √(A / π)`, `r = √(${fmt(v.A)} / 3.14159)`, `r = ${fmt(res)} m`] };
    },
  },
  {
    id: 'compound-interest',
    subject: 'math',
    title: 'Compound Growth / Interest',
    equationDisplay: 'A = P × (1 + r)ᵗ',
    tip: 'Enter annual rate r as a percentage (e.g. 5 for 5%).',
    variables: [
      { key: 'A', symbol: 'A', name: 'Final Amount', defaultVal: 1102.5, siUnit: 'units', units: noUnits('units') },
      { key: 'P', symbol: 'P', name: 'Principal', defaultVal: 1000, siUnit: 'units', units: noUnits('units') },
      { key: 'r', symbol: 'r%', name: 'Annual Rate (%)', defaultVal: 5, siUnit: '%', units: noUnits('%') },
      { key: 't', symbol: 't', name: 'Years', defaultVal: 2, siUnit: 'yr', units: noUnits('yr') },
    ],
    solve: (k, v) => {
      const rate = v.r / 100;
      if (k === 'A') {
        const res = v.P * Math.pow(1 + rate, v.t);
        return { siResult: res, steps: [`A = P × (1 + r/100)ᵗ`, `A = ${fmt(v.P)} × (1 + ${fmt(rate)})^${fmt(v.t)}`, `A = ${fmt(res)}`] };
      }
      if (k === 'P') {
        const res = v.A / Math.pow(1 + rate, v.t);
        return { siResult: res, steps: [`P = A / (1 + r/100)ᵗ`, `P = ${fmt(v.A)} / (1 + ${fmt(rate)})^${fmt(v.t)}`, `P = ${fmt(res)}`] };
      }
      if (k === 'r') {
        const res = (Math.pow(v.A / v.P, 1 / v.t) - 1) * 100;
        return { siResult: res, steps: [`r% = ((A / P)^(1/t) - 1) × 100`, `r% = ((${fmt(v.A)} / ${fmt(v.P)})^(1/${fmt(v.t)}) - 1) × 100`, `r% = ${fmt(res)}%`] };
      }
      const res = Math.log(v.A / v.P) / Math.log(1 + rate);
      return { siResult: res, steps: [`t = ln(A / P) / ln(1 + r)`, `t = ln(${fmt(v.A / v.P)}) / ln(${fmt(1 + rate)})`, `t = ${fmt(res)} yr`] };
    },
  },
  {
    id: 'cylinder-volume',
    subject: 'math',
    title: 'Volume of a Cylinder',
    equationDisplay: 'V = π × r² × h',
    tip: 'Keep both radius r and height h in meters for cubic meters (m³).',
    variables: [
      { key: 'V', symbol: 'V', name: 'Volume', defaultVal: 1.5708, siUnit: 'm³', units: volumeM3Units },
      { key: 'r', symbol: 'r', name: 'Radius', defaultVal: 0.5, siUnit: 'm', units: lengthUnits },
      { key: 'h', symbol: 'h', name: 'Height', defaultVal: 2, siUnit: 'm', units: lengthUnits },
    ],
    solve: (k, v) => {
      if (k === 'V') {
        const res = Math.PI * v.r * v.r * v.h;
        return { siResult: res, steps: [`V = π × r² × h`, `V = π × (${fmt(v.r)})² × ${fmt(v.h)}`, `V = ${fmt(res)} m³`] };
      }
      if (k === 'r') {
        const res = Math.sqrt(v.V / (Math.PI * v.h));
        return { siResult: res, steps: [`r = √(V / (π × h))`, `r = √(${fmt(v.V)} / (π × ${fmt(v.h)}))`, `r = ${fmt(res)} m`] };
      }
      const res = v.V / (Math.PI * v.r * v.r);
      return { siResult: res, steps: [`h = V / (π × r²)`, `h = ${fmt(v.V)} / (π × (${fmt(v.r)})²)`, `h = ${fmt(res)} m`] };
    },
  },
];

const SUBJECT_TABS: Array<{ id: 'all' | FormulaSubject; label: string }> = [
  { id: 'all', label: 'All Subjects' },
  { id: 'physics', label: 'Physics' },
  { id: 'chemistry', label: 'Chemistry' },
  { id: 'math', label: 'Mathematics' },
  { id: 'electrical', label: 'Electrical' },
];

export interface FormulaStudioProps {
  defaultSubject?: 'all' | FormulaSubject;
  embedded?: boolean;
}

export default function FormulaStudio({
  defaultSubject = 'all',
  embedded = false,
}: FormulaStudioProps = {}) {
  const [subjectTab, setSubjectTab] = useState<'all' | FormulaSubject>(defaultSubject);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(() => {
    if (defaultSubject !== 'all') {
      return FORMULAS.find((f) => f.subject === defaultSubject)?.id || FORMULAS[0].id;
    }
    return FORMULAS[0].id;
  });

  useEffect(() => {
    setSubjectTab(defaultSubject);
    if (defaultSubject !== 'all') {
      const match = FORMULAS.find((f) => f.subject === defaultSubject);
      if (match) setSelectedId(match.id);
    }
  }, [defaultSubject]);

  const visibleFormulas = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FORMULAS.filter((f) => {
      if (subjectTab !== 'all' && f.subject !== subjectTab) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.equationDisplay.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q)
      );
    });
  }, [subjectTab, search]);

  const activeFormula = useMemo(
    () => visibleFormulas.find((f) => f.id === selectedId) || visibleFormulas[0] || FORMULAS[0],
    [visibleFormulas, selectedId]
  );

  const [solveForKey, setSolveForKey] = useState(activeFormula.variables[0].key);
  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});
  const [unitIndices, setUnitIndices] = useState<Record<string, number>>({});

  useEffect(() => {
    setSolveForKey(activeFormula.variables[0].key);
    const nextVals: Record<string, string> = {};
    const nextUnits: Record<string, number> = {};
    for (const v of activeFormula.variables) {
      nextVals[v.key] = String(v.defaultVal);
      nextUnits[v.key] = 0;
    }
    setRawInputs(nextVals);
    setUnitIndices(nextUnits);
  }, [activeFormula.id]);

  const computed = useMemo(() => {
    const siMap: Record<string, number> = {};
    for (const v of activeFormula.variables) {
      if (v.key === solveForKey) continue;
      const parsed = Number(rawInputs[v.key] ?? v.defaultVal);
      const unitOpt = v.units[unitIndices[v.key] ?? 0] || v.units[0];
      siMap[v.key] = Number.isFinite(parsed) ? unitOpt.toSi(parsed) : v.defaultVal;
    }
    const { siResult, steps } = activeFormula.solve(solveForKey, siMap);
    const targetVar = activeFormula.variables.find((v) => v.key === solveForKey) || activeFormula.variables[0];
    const targetUnit = targetVar.units[unitIndices[solveForKey] ?? 0] || targetVar.units[0];
    const converted = Number.isFinite(siResult) ? targetUnit.fromSi(siResult) : NaN;
    return {
      targetVar,
      targetUnit,
      displayResult: fmt(converted),
      siResultDisplay: fmt(siResult),
      steps,
    };
  }, [activeFormula, solveForKey, rawInputs, unitIndices]);

  return (
    <div className={embedded ? 'space-y-6' : 'max-w-7xl mx-auto space-y-8'}>
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <WifiOff size={13} />
            <span>Works 100% Offline</span>
            <span aria-hidden="true">·</span>
            <span className="text-muted-foreground">Instant Unit Conversion + Step-by-Step Math</span>
          </div>
          <h2 className={embedded ? 'text-2xl font-bold tracking-tight text-foreground' : 'text-3xl md:text-4xl font-bold tracking-tight text-foreground'}>
            Formula Sheet &amp; Solver Studio
          </h2>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Pick any board formula, choose which variable to solve for, enter numbers with mixed units (cm, km/h, mA, kPa, °C), and inspect the exact step-by-step SI substitution.
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search formula (Ohm, gas, energy)..."
            className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-border bg-card text-xs font-medium"
          />
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-muted rounded-xl border border-border w-fit">
        {SUBJECT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubjectTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subjectTab === tab.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left List: Formula Cards */}
        <section className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
          {visibleFormulas.map((f) => {
            const active = f.id === activeFormula.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedId(f.id)}
                className={`text-left p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                  active
                    ? 'border-primary bg-primary/10 shadow-sm'
                    : 'border-border bg-card hover:bg-muted/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {f.subject}
                  </p>
                  <h3 className="text-sm font-bold text-foreground truncate">{f.title}</h3>
                </div>
                <span className="font-mono text-xs font-bold text-primary shrink-0 tabular-nums">
                  {f.equationDisplay}
                </span>
              </button>
            );
          })}
        </section>

        {/* Right Interactive Solver */}
        <section className="lg:col-span-7 bg-card border border-border rounded-2xl p-6 md:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {activeFormula.subject}
              </p>
              <h2 className="text-2xl font-bold text-foreground">{activeFormula.title}</h2>
            </div>
            <div className="px-4 py-2 rounded-xl bg-primary/10 border border-primary/20 font-mono text-lg font-extrabold text-primary tabular-nums">
              {activeFormula.equationDisplay}
            </div>
          </div>

          {/* Solve For Variable Picker */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">Solve For Variable:</p>
            <div className="flex flex-wrap gap-2">
              {activeFormula.variables.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setSolveForKey(v.key)}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                    solveForKey === v.key
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                  }`}
                >
                  {v.symbol} ({v.name})
                </button>
              ))}
            </div>
          </div>

          {/* Known Inputs + Unit Converters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {activeFormula.variables.map((v) => {
              const isTarget = v.key === solveForKey;
              return (
                <div
                  key={v.key}
                  className={`p-4 rounded-xl border space-y-2 ${
                    isTarget ? 'border-primary/40 bg-primary/5' : 'border-border bg-muted/20'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-foreground">
                      {v.symbol} · {v.name}
                    </span>
                    {isTarget && <span className="font-semibold text-primary">Target Output</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {isTarget ? (
                      <div className="flex-1 px-3 py-2 rounded-lg bg-background border border-primary/30 text-sm font-extrabold text-primary tabular-nums">
                        {computed.displayResult}
                      </div>
                    ) : (
                      <input
                        type="number"
                        step="any"
                        value={rawInputs[v.key] ?? ''}
                        onChange={(e) => setRawInputs((prev) => ({ ...prev, [v.key]: e.target.value }))}
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-background border border-border text-sm font-semibold tabular-nums"
                      />
                    )}

                    <select
                      value={unitIndices[v.key] ?? 0}
                      onChange={(e) =>
                        setUnitIndices((prev) => ({ ...prev, [v.key]: Number(e.target.value) }))
                      }
                      className="px-2.5 py-2 rounded-lg bg-background border border-border text-xs font-semibold"
                    >
                      {v.units.map((uOpt, idx) => (
                        <option key={uOpt.label} value={idx}>
                          {uOpt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Result Banner + Step-by-Step SI Calculation */}
          <div className="p-5 rounded-2xl bg-muted/30 border border-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Calculator size={16} className="text-primary" />
                <span>Step-by-Step SI Solution</span>
              </div>
              <span className="text-base font-extrabold text-primary tabular-nums">
                {computed.targetVar.symbol} = {computed.displayResult} {computed.targetUnit.label}
              </span>
            </div>

            <div className="space-y-1.5 font-mono text-xs sm:text-sm text-foreground bg-background rounded-xl p-4 border border-border tabular-nums">
              {computed.steps.map((line, i) => (
                <div key={i} className={i === computed.steps.length - 1 ? 'font-bold text-primary' : ''}>
                  {line}
                </div>
              ))}
            </div>

            <div className="flex items-start gap-2 text-xs text-muted-foreground pt-1">
              <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Exam Tip: {activeFormula.tip}</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

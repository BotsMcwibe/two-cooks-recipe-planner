export function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

export function throttle(func, limit) {
  let inThrottle;
  return function (...args) {
    if (!inThrottle) {
      func.apply(this, args);
      inThrottle = true;
      setTimeout(() => (inThrottle = false), limit);
    }
  };
}

export function deepClone(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return new Date(obj.getTime());
  if (obj instanceof Array) return obj.map(item => deepClone(item));
  if (typeof obj === 'object') {
    const clonedObj = {};
    for (const key in obj) {
      if (obj.hasOwnProperty(key)) {
        clonedObj[key] = deepClone(obj[key]);
      }
    }
    return clonedObj;
  }
}

export function formatNiceAmount(amount, unitAbbr) {
  if (unitAbbr === 'g_helt_huvud') {
    if (!(amount > 0)) return '0 huvud';
    const weight = amount >= 1000
      ? `${(amount / 1000).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} kg`
      : `${Math.max(1, Math.round(amount / 10) * 10)} g`;
    return `1 helt huvud (ca ${weight})`;
  }
  const tiny = ['nypa', 'skvätt', 'klick', 'tsk', 'msk'];
  const isCount = ['st', 'pkt', 'burk', 'kruka', 'huvud', 'skiva'].includes(unitAbbr);
  if (isCount) {
    const whole = Math.floor(amount);
    const rest = amount - whole;
    const thirds = Math.abs(rest - 1 / 3) < 1e-8 ? '⅓'
      : Math.abs(rest - 2 / 3) < 1e-8 ? '⅔' : '';
    if (thirds) return `${whole || ''}${thirds} ${unitAbbr}`;
  }
  let rounded = amount;
  if (tiny.includes(unitAbbr) || isCount) {
    rounded = Math.round(amount * 2) / 2;
  } else if (amount >= 10) {
    rounded = Math.round(amount);
  } else if (amount >= 1) {
    rounded = Math.round(amount * 10) / 10;
  } else {
    rounded = Math.round(amount * 100) / 100;
  }
  // A positive dash of spice or a partial ingredient must not display as zero.
  if (amount > 0 && rounded === 0) {
    return `${amount.toLocaleString('sv-SE', { maximumSignificantDigits: 2 })} ${unitAbbr}`.trim();
  }
  const toFraction = (val) => {
    if (Math.abs(val - Math.floor(val) - 0.5) < 1e-9) {
      const whole = Math.floor(val);
      return whole === 0 ? '½' : `${whole}½`;
    }
    return `${val}`;
  };
  const disp = (tiny.includes(unitAbbr) || isCount) ? toFraction(rounded) : `${rounded}`;
  return `${disp} ${unitAbbr}`.trim();
}

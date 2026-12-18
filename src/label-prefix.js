export function commonLabelPrefix(names) {
    if (names.length < 2) return '';
    const first = names[0];
    let length = first.length;
    for (const name of names.slice(1)) {
        let i = 0;
        while (i < length && name[i] === first[i]) i++;
        length = i;
    }
    const prefix = first.slice(0, length).match(/^.*[_.: -]/u)?.[0] ?? '';
    // A stem of digits and separators only ("1." in 1.5배, "2024_") carries the value, not a shared name.
    if (!prefix || !/[^\d_.: -]/u.test(prefix)) return '';
    const suffixes = names.map(name => name.slice(prefix.length).trim());
    return suffixes.every(Boolean) && new Set(suffixes).size === names.length ? prefix : '';
}

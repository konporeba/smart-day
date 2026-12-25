// Deno reads this package as CommonJS, where the classes hang off the default export.
import pkg from 'npm:rrule@2.8.1';
export const RRule = (pkg as unknown as typeof import('rrule')).RRule;

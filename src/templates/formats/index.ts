import { ACL_FORMAT } from './acl.ts';
import { ACMART_FORMAT } from './acmart.ts';
import { APA7_FORMAT } from './apa7.ts';
import { ARTICLE_FORMAT } from './article.ts';
import { ELSARTICLE_FORMAT } from './elsarticle.ts';
import type { ClassFormat } from './front.ts';
import { ICML_FORMAT } from './icml.ts';
import { IEEETRAN_FORMAT } from './ieeetran.ts';
import { LLNCS_FORMAT } from './llncs.ts';
import { REVTEX_FORMAT } from './revtex.ts';

/** The classes a document can be switched between (ADR 0048). */
export const CLASS_FORMATS: readonly ClassFormat[] = [
  ARTICLE_FORMAT,
  ELSARTICLE_FORMAT,
  LLNCS_FORMAT,
  IEEETRAN_FORMAT,
  ACMART_FORMAT,
  REVTEX_FORMAT,
  APA7_FORMAT,
];

/** Conferences whose style file has a title page or packages of its own. */
export const VENUE_FORMATS: readonly ClassFormat[] = [ACL_FORMAT, ICML_FORMAT];

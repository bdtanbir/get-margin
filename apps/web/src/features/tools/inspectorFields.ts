import { normalizeUri } from '@/lib/linkUrl'
import type { EditObject, FieldObject } from '@margin/pdf-core'
import { FONTS, WEIGHT_NAMES, familyLabel, fitStyle, hasItalic, weightsOf } from '@/lib/fonts'
import { normalizeSpans, stripAxes } from '@/features/patch/linePatch'
import { weightOf, type TextPatchObject } from '@margin/pdf-core'

/**
 * A patch's pieces moved to a new family: each piece's own weight and
 * slope snapped to faces the family has, as the patch's own are.
 */
function refitSpans(o: TextPatchObject, family: string): TextPatchObject['spans'] {
  return normalizeSpans(o.spans?.map((s) => {
    if (s.weight === undefined && s.italic === undefined) return s
    const fitted = fitStyle(family, { weight: s.weight ?? weightOf(o), italic: s.italic ?? o.italic === true })
    return { ...s, ...fitted }
  }))
}

/** The change that puts an object in `family`, in faces that family has. */
export function moveToFamily(object: EditObject, family: string): Record<string, unknown> {
  return {
    fontFamily: family,
    ...fitStyle(family, object as { weight?: number; italic?: boolean }),
    ...(object.kind === 'textPatch' && object.spans ? { spans: refitSpans(object, family) } : {}),
  }
}

export type Field =
  | {
      key: string; label: string; type: 'number'; min: number; max: number; step: number
      /**
       * How many DISPLAY units one stored unit is worth, when the two differ.
       * Opacity is the case: the format stores 0..1 (/CA, and every writer
       * and golden below it), while "0.15" in a box is a number the reader
       * has to translate and 15 is one they just read.
       *
       * Declared on the field rather than special-cased in the Inspector, so
       * the read and the write can never disagree about the unit.
       */
      scale?: number
    }
  | { key: string; label: string; type: 'color' }
  | {
      key: string; label: string; type: 'text'
      /**
       * Applied when the edit is COMMITTED (change/blur), not on every
       * keystroke -- normalising mid-typing would fight the caret. Throwing
       * rejects the edit and surfaces the message, which is how a
       * `javascript:` URL stays unrepresentable in the edit document.
       */
      normalize?: (value: string) => string
    }
  | {
      key: string; label: string; type: 'select'; options: Array<{ value: string; label: string }>
      /**
       * Store the chosen option as a NUMBER. A `<select>` hands back a
       * string whatever its options were, and a weight stored as "700"
       * is one `faceKey` spells differently from 700 -- the writer would
       * be asked for a face nobody loaded.
       */
      numeric?: boolean
    }
  | { key: string; label: string; type: 'boolean' }
  /** A list the user adds to and removes from -- a choice field's options. */
  | { key: string; label: string; type: 'list' }
  /** Static text. `key` is unused, but keeps the render loop uniform. */
  | { key: string; label: string; type: 'note'; text: string }

const OPACITY: Field = {
  key: 'opacity', label: 'Opacity', type: 'number',
  min: 0, max: 100, step: 5, scale: 100,
}

/**
 * A stored value in the units the field SHOWS.
 *
 * Rounded to two decimals because floating point turns 0.29 * 100 into
 * 28.999999999999996, and a box reading that is worse than the decimal it
 * replaced. Two decimals is finer than any step offered, so nothing a user
 * can type is lost on the way back.
 */
export function toDisplay(field: Field, stored: unknown): unknown {
  if (field.type !== 'number' || !field.scale || typeof stored !== 'number') return stored
  return Number((stored * field.scale).toFixed(2))
}

/** The inverse: what the user typed, in the units the document stores. */
export function fromDisplay(field: Field, shown: number): number {
  return field.type === 'number' && field.scale ? shown / field.scale : shown
}
const ROTATION: Field = { key: 'rotation', label: 'Rotation', type: 'number', min: -180, max: 180, step: 1 }

const SHAPE: Field[] = [
  { key: 'stroke', label: 'Stroke', type: 'color' },
  { key: 'strokeWidth', label: 'Stroke width', type: 'number', min: 0, max: 24, step: 0.5 },
  { key: 'fill', label: 'Fill', type: 'color' },
  OPACITY, ROTATION,
]

/**
 * The font picker, shared by the text tool and the document-text editor.
 *
 * Built from the curated set rather than hardcoded: a font added to
 * lib/fonts.ts must appear in the picker, or it exists only to whoever
 * reads the source.
 */
const FONT_FAMILY: Field = {
  key: 'fontFamily', label: 'Font', type: 'select',
  options: FONTS.map((f) => ({ value: f.family, label: familyLabel(f) })),
}

/**
 * The weights THIS family has a file for, not the eight the format allows.
 *
 * Built per object because the list depends on the family: Merriweather
 * starts at 300 and Lobster is one weight. Offering 100 for a family that
 * has no 100 would be offering something the writer can only refuse, and
 * a select that lists what exists is the honest version of the checkbox
 * this used to be.
 */
function weightField(family: string): Field {
  return {
    key: 'weight', label: 'Weight', type: 'select', numeric: true,
    options: weightsOf(family).map((w) => ({
      value: String(w), label: `${w} ${WEIGHT_NAMES[w] ?? ''}`.trim(),
    })),
  }
}

/**
 * Its own file, not the regular sheared over.
 *
 * A checkbox beside the weight rather than folded into a single "Style"
 * picker: the two combine, so a combined list would be spelling out a
 * product of two independent axes. Absent for a family with no italic
 * files -- a box that can only be unticked is a box that should not be
 * there.
 */
const ITALIC: Field = { key: 'italic', label: 'Italic', type: 'boolean' }

function faceFields(o: { fontFamily: string }): Field[] {
  return hasItalic(o.fontFamily) ? [FONT_FAMILY, weightField(o.fontFamily), ITALIC]
    : [FONT_FAMILY, weightField(o.fontFamily)]
}

/**
 * Extra points between each pair of characters. Reaches below zero because
 * tightening a heading is as ordinary a request as loosening one, and
 * stops at -2 because further than that the letters overprint.
 */
const LETTER_SPACING: Field = {
  key: 'letterSpacing', label: 'Letter spacing', type: 'number', min: -2, max: 20, step: 0.1,
}

/**
 * Line pitch as a multiple of the size, the number a word processor
 * shows: 1 is set solid, 1.2 is the default every stored object was laid
 * out at, 2 is double-spaced.
 */
const LINE_HEIGHT_FIELD: Field = {
  key: 'lineHeight', label: 'Line spacing', type: 'number', min: 0.8, max: 3, step: 0.05,
}

const text = (o: { fontFamily: string }): Field[] => [
  ...faceFields(o),
  { key: 'fontSize', label: 'Size', type: 'number', min: 4, max: 144, step: 1 },
  { key: 'color', label: 'Colour', type: 'color' },
  {
    key: 'align', label: 'Align', type: 'select',
    options: [
      { value: 'left', label: 'Left' },
      { value: 'center', label: 'Centre' },
      { value: 'right', label: 'Right' },
    ],
  },
  LETTER_SPACING, LINE_HEIGHT_FIELD,
  OPACITY, ROTATION,
]

/**
 * A replacement for a line of the DOCUMENT's own text.
 *
 * Deliberately not `text`. Alignment is not offered because a patch has
 * no box of its own to align within -- it redraws a line the document
 * laid out, from that line's own left edge -- so the control would be
 * three choices that all did the same thing.
 *
 * Everything else here is INHERITED from the line being replaced and then
 * made correctable. That is the shape of the whole feature: weight,
 * slope, size, and colour are all read off the line MuPDF extracted, and
 * every one of them used to be decided for the user and decided wrongly
 * -- patches were drawn upright, regular, and black, at a size stored as
 * 0 meaning "work it out at export", which is not a number anybody can
 * edit. The FAMILY is still the user's choice, because `isSerif()` is the
 * one flag MuPDF reports that cannot be trusted on an embedded font.
 *
 * Size steps in halves and reaches down to 1pt rather than the text
 * tool's 4pt floor: document text is routinely smaller than anything
 * anyone would place by hand, and the fine print on a real payment slip
 * sits around 5.
 */
const textPatch = (o: { fontFamily: string }): Field[] => [
  ...faceFields(o),
  { key: 'fontSize', label: 'Size', type: 'number', min: 1, max: 144, step: 0.5 },
  { key: 'color', label: 'Colour', type: 'color' },
  // Letter spacing only. A patch replaces ONE line, so there is nothing
  // for a line height to space.
  LETTER_SPACING,
]

/**
 * The stored change one edited field means.
 *
 * Almost always `{ [key]: value }`. The exception is the FAMILY: a family
 * change has to carry the weight and slope with it, snapped to faces the
 * new family has, in the same undo step -- or moving a 300 heading to a
 * family that starts at 400 leaves an object the writer refuses to draw,
 * and undoing the snap separately would restore that object.
 */
export function patchFor(
  object: EditObject,
  field: Field,
  value: unknown,
): Record<string, unknown> {
  const stored = field.type === 'select' && field.numeric ? Number(value) : value
  if (field.key === 'fontFamily' && typeof stored === 'string') {
    return moveToFamily(object, stored)
  }
  /**
   * On a line with differently-styled pieces, the inspector's Weight,
   * Italic and Colour are WHOLE-LINE settings: choosing 700 makes every
   * word bold, including the ones that already were. So the pieces' own
   * overrides for that axis go, in the same undo step. Size does not --
   * pieces store their size as a fraction of the line's, so a superscript
   * grows with it.
   */
  if (object.kind === 'textPatch' && object.spans) {
    const axis = ({ weight: 'weight', italic: 'italic', color: 'color' } as const)[
      field.key as 'weight' | 'italic' | 'color'
    ]
    if (axis) return { [field.key]: stored, spans: stripAxes(object.spans, [axis]) }
  }
  return { [field.key]: stored }
}

/**
 * A form field's properties, which depend on the field's TYPE and not only
 * on its kind -- options belong to a dropdown and nowhere else, multiline to
 * a text field and nowhere else. Offering every property for every type
 * would put "Options" on a checkbox, which is not a setting so much as a
 * question with no answer.
 */
function formField(o: FieldObject): Field[] {
  const fields: Field[] = [
    {
      key: 'fieldType', label: 'Type', type: 'select',
      options: [
        { value: 'text', label: 'Text' },
        { value: 'checkbox', label: 'Checkbox' },
        { value: 'radio', label: 'Radio button' },
        { value: 'dropdown', label: 'Dropdown' },
        { value: 'listbox', label: 'List box' },
        { value: 'signature', label: 'Signature' },
      ],
    },
    {
      key: 'name', label: 'Name', type: 'text',
      // A field with no /T cannot hold a value: the format addresses values
      // BY name. Rejecting it here means the export never has to.
      normalize: (v: string) => {
        if (v.trim() === '') throw new Error('A form field needs a name.')
        return v.trim()
      },
    },
  ]

  if (o.fieldType === 'radio') {
    fields.push({
      key: 'exportValue', label: 'Option value', type: 'text',
      // Two buttons sharing an export value are ONE button: mupdf derives a
      // button's identity from its /AP /N keys, and toggling either would
      // turn on both. "Off" is the universal unselected state.
      normalize: (v: string) => {
        const t = v.trim()
        if (t === '') throw new Error('A radio button needs an option value.')
        if (t === 'Off') throw new Error('"Off" is reserved for an unselected button.')
        return t
      },
    })
  }

  if (o.fieldType === 'dropdown' || o.fieldType === 'listbox') {
    fields.push({ key: 'options', label: 'Options', type: 'list' })
  }

  if (o.fieldType === 'text') {
    fields.push({ key: 'multiline', label: 'Multiple lines', type: 'boolean' })
    fields.push({ key: 'maxLength', label: 'Max length', type: 'number', min: 0, max: 4096, step: 1 })
  }

  if (o.fieldType === 'signature') {
    fields.push({
      key: 'note', label: '', type: 'note',
      // Said plainly, because the alternative is a user believing this app
      // signs documents. It places a box for a signature; it does not sign.
      text: 'A place for a signature. get-margin does not sign documents.',
    })
  }

  if (o.fieldType !== 'signature') {
    fields.push({ key: 'required', label: 'Required', type: 'boolean' })
    fields.push({ key: 'readOnly', label: 'Read only', type: 'boolean' })
  }

  return fields
}

/**
 * Kind -> editable fields. Adding a field here is all a tool task needs to
 * do to make it editable; the Inspector renders whatever this returns, so no
 * tool ships its own bespoke panel.
 */
const REGISTRY: Partial<Record<EditObject['kind'], Field[]>> = {
  rect: SHAPE, ellipse: SHAPE, line: SHAPE, arrow: SHAPE,
  whiteout: [{ key: 'fill', label: 'Colour', type: 'color' }, OPACITY],
  ink: [
    { key: 'color', label: 'Colour', type: 'color' },
    { key: 'strokeWidth', label: 'Thickness', type: 'number', min: 0.5, max: 24, step: 0.5 },
    OPACITY,
  ],
  highlight: [{ key: 'color', label: 'Colour', type: 'color' }, OPACITY],
  underline: [{ key: 'color', label: 'Colour', type: 'color' }, OPACITY],
  strikeout: [{ key: 'color', label: 'Colour', type: 'color' }, OPACITY],
  link: [{ key: 'uri', label: 'URL', type: 'text', normalize: normalizeUri }],
  image: [OPACITY, ROTATION],
  signature: [OPACITY, ROTATION],
}

/**
 * Takes the OBJECT, not just its kind: a form field's properties depend on
 * its fieldType, a text object's on its family, and every other kind
 * ignores the argument entirely.
 */
export function fieldsFor(object: EditObject): Field[] {
  if (object.kind === 'field') return formField(object)
  if (object.kind === 'text') return text(object)
  if (object.kind === 'textPatch') return textPatch(object)
  return REGISTRY[object.kind] ?? []
}

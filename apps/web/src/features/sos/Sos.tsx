import { CATEGORIES, SosInput, type Category } from '@safesos/shared'
import { zodResolver } from '@hookform/resolvers/zod'
import { Ban, Building2, Camera, CircleHelp, Flame, HeartPulse, LocateFixed, MapPin, Minus, Mountain, Phone, Plus, Trash2, Waves, Zap, PersonStanding, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useNavigate, useSearchParams } from 'react-router'
import type { z } from 'zod'
import { useT } from '../../app/i18n.ts'
import { choosePlace, locate, useGeo } from '../../app/ui.ts'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, IconButton, Panel, SimTag, Switch } from '../../components/ui/core.tsx'
import { Textarea } from '../../components/ui/form.tsx'
import { toast } from '../../components/ui/overlay.tsx'
import { cx, km } from '../../lib/format.ts'
import { useOverview } from '../../lib/live.ts'
import { useConnection } from '../citizen/Shell.tsx'
import { usePlace } from '../citizen/Home.tsx'
import { createReport } from './queue.ts'
import { VoiceSos } from './VoiceSos.tsx'

export const CATEGORY_ICON: Record<Category, LucideIcon> = { flood: Waves, trapped: PersonStanding, medical: HeartPulse, fire: Flame, collapse: Building2, landslide: Mountain, electrical: Zap, road_blocked: Ban, other: CircleHelp }
const Form = SosInput.omit({ idempotencyKey: true, createdOnDeviceAt: true, queuedOffline: true })
type Values = z.input<typeof Form>

/** Shrinks the photo so it can travel over a weak connection. Redrawing also drops EXIF data such as GPS position. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file), k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('photo'))), 'image/jpeg', 0.78))
}

export function Sos() {
  const { t, cat } = useT(), go = useNavigate(), geo = useGeo(), place = usePlace(), c = useConnection(), [params] = useSearchParams()
  const running = useOverview().data?.simulation?.status === 'running'
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null), [accuracy, setAccuracy] = useState<number | null>(null)
  const { register, control, handleSubmit, setValue, watch, formState: { errors: e, isSubmitting, submitCount } } = useForm<Values, unknown, z.output<typeof Form>>({ resolver: zodResolver(Form), defaultValues: { category: (CATEGORIES as readonly string[]).includes(params.get('type') ?? '') ? (params.get('type') as Category) : undefined, description: '', peopleCount: 1, medicalNeed: false, practice: false, location: undefined } })
  const at = watch('location'), category = watch('category')
  useEffect(() => { if (geo.state === 'idle') void locate() }, [])                                           // opening the SOS form is the request for location
  useEffect(() => { if (place) { setValue('location', { lat: place.at.lat, lng: place.at.lng }, { shouldValidate: submitCount > 0 }); setAccuracy('accuracyM' in place.at ? place.at.accuracyM : null) } }, [place, setValue, submitCount])
  useEffect(() => { if (!running) setValue('practice', false) }, [running, setValue])
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])
  const pin = (p: { lat: number; lng: number }) => choosePlace(p)
  const send = handleSubmit(async (v) => {
    try { const r = await createReport({ ...v, accuracyM: accuracy }, photo?.blob); void go(`/app/reports/${r.key}`, { replace: true }) }
    catch { toast('This phone could not save the report. Call 112 now.', 'error') }
  })
  return (
    <form noValidate onSubmit={send} className="mx-auto grid max-w-5xl gap-4 pt-2 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="lg:col-span-2 flex flex-wrap items-end justify-between gap-4"><h1 className="headline text-[34px] sm:text-[44px]">{t('sendSos')}.</h1><a href="tel:112" className="inline-flex h-10 items-center gap-2 rounded-md bg-critical/15 px-4 text-[#f7b0ab] hover:bg-critical/25"><Phone className="size-4" aria-hidden />{t('call112')}</a></div>
      <div className="lg:col-span-2">
        <VoiceSos
          location={at ?? null}
          locationLabel={place?.label ?? null}
          accuracyM={accuracy}
          practice={!!watch('practice')}
          onExtracted={(v) => {
            setValue('category', v.category, { shouldValidate: true })
            setValue('peopleCount', v.peopleCount)
            setValue('medicalNeed', v.medicalNeed)
            setValue('description', v.description)
          }}
        />
      </div>
      <div className="grid content-start gap-4">
        <Panel>
          <Controller control={control} name="category" render={({ field }) => (
            <fieldset aria-describedby={e.category ? 'cat-e' : undefined}>
              <legend className="mb-3 text-[15px]">{t('whatHappened')}</legend>
              <div className="grid grid-cols-3 gap-2">
                {CATEGORIES.map((k, i) => { const Icon = CATEGORY_ICON[k], on = field.value === k; return (
                  <label key={k} className={cx('relative grid min-h-[92px] cursor-pointer content-center justify-items-center gap-2 rounded-lg px-1.5 py-3 text-center text-[13px] leading-tight transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent', on ? 'bg-ink text-bg' : 'bg-raised/70 text-dim hover:bg-raised hover:text-ink')}>
                    <input ref={i === 0 ? field.ref : undefined} type="radio" name="category" value={k} checked={on} onChange={() => field.onChange(k)} className="absolute inset-0 cursor-pointer opacity-0" /><Icon className="size-6" strokeWidth={1.6} aria-hidden />{cat(k)}
                  </label>
                ) })}
              </div>
              {e.category && <p id="cat-e" role="alert" className="mt-2 text-[13px] text-[#f59a94]">Choose what is happening.</p>}
            </fieldset>
          )} />
        </Panel>
        <Panel className="grid gap-4" bodyClass="grid gap-5">
          <Controller control={control} name="peopleCount" render={({ field }) => { const n = field.value ?? 1; return (
            <div className="flex items-center justify-between gap-4"><span id="ppl">{t('howMany')}</span><div className="flex items-center gap-1" role="group" aria-labelledby="ppl"><IconButton label="One fewer" icon={Minus} disabled={n <= 1} onClick={() => field.onChange(n - 1)} /><output className="figure w-14 text-center text-2xl" aria-live="polite">{n}</output><IconButton label="One more" icon={Plus} disabled={n >= 500} onClick={() => field.onChange(n + 1)} /></div></div>
          ) }} />
          <Controller control={control} name="medicalNeed" render={({ field }) => <div className="flex items-center justify-between gap-4"><span>{t('medical')}</span><Switch label={t('medical')} checked={!!field.value} onChange={field.onChange} /></div>} />
          <Textarea label={t('describe')} hint={t('describeHint')} maxLength={1000} {...register('description')} error={e.description?.message} />
          <div>
            {photo ? <div className="flex items-center gap-3"><img src={photo.url} alt="The photo you added" className="size-20 rounded-md object-cover" /><Button size="sm" look="ghost" icon={Trash2} onClick={() => setPhoto(null)}>Remove photo</Button></div>
              : <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-raised px-4 font-medium hover:bg-[#2b392f] has-focus-visible:outline-2 has-focus-visible:outline-accent"><Camera className="size-4" aria-hidden />{t('photo')}<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={async (ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (!f) return; try { const blob = await shrinkPhoto(f); setPhoto({ blob, url: URL.createObjectURL(blob) }) } catch { toast('That file could not be read as a photo.', 'error') } }} /></label>}
            <p className="mt-2 text-xs text-faint">The SOS goes first. The photo follows when the connection allows.</p>
          </div>
        </Panel>
      </div>
      <div className="grid content-start gap-4">
        <Panel title={t('whereAreYou')} aside={<Button size="sm" icon={LocateFixed} busy={geo.state === 'asking'} onClick={() => void locate()}>{t('useLocation')}</Button>}>
          <OpsMap label="Set where help is needed. Tap the map to move the pin." className="h-64 rounded-md" zoom={14} center={at ? [at.lat, at.lng] : undefined} focus={at ?? null} focusZoom={15} pin={at ?? null} onPin={pin} onMapClick={pin} />
          <p className="mt-2.5 flex items-start gap-2 text-[13px] text-dim"><MapPin className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />{at ? <span>{place?.label}{accuracy ? `, within ${km(Math.max(10, accuracy))}` : ''}. <span className="num text-faint">{at.lat.toFixed(4)}, {at.lng.toFixed(4)}</span><br />Drag the pin or tap the map to correct it.</span> : geo.state === 'asking' ? 'Finding you.' : 'Tap the map to show where help is needed.'}</p>
          {e.location && <p role="alert" className="mt-2 text-[13px] text-[#f59a94]">Set the location so responders can find you.</p>}
        </Panel>
        {running && <Controller control={control} name="practice" render={({ field }) => <div className="rounded-lg border border-dashed border-moderate/50 p-4"><div className="flex items-center justify-between gap-3"><SimTag>Practice report</SimTag><Switch label="Send as a practice report" checked={!!field.value} onChange={field.onChange} /></div><p className="mt-2 text-[13px] text-dim">{field.value ? 'This goes to the drill only and is deleted when it is reset.' : 'A drill is running. Leave this off if you really need help.'}</p></div>} />}
        <Button type="submit" look="danger" size="lg" busy={isSubmitting} className="h-14 text-base">{category ? `${t('sendSos')}: ${cat(category)}` : t('sendSos')}</Button>
        <p className="text-center text-[13px] text-dim">{c.up ? 'You will see when the server confirms it.' : 'No connection. The report waits on this phone and is sent later.'}</p>
      </div>
    </form>
  )
}

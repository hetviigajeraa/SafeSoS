import { zodResolver } from '@hookform/resolvers/zod'
import { ProfileInput } from '@safesos/shared'
import { House, LocateFixed, LogOut, Plus, Trash2 } from 'lucide-react'
import { useEffect } from 'react'
import { Controller, useFieldArray, useForm } from 'react-hook-form'
import type { z } from 'zod'
import { setLang } from '../../app/ui.ts'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, IconButton, PageHead, Panel } from '../../components/ui/core.tsx'
import { Input, Select, Textarea } from '../../components/ui/form.tsx'
import { toast, toastError } from '../../components/ui/overlay.tsx'
import { api, loadMe, signOut } from '../../lib/api.ts'
import { useMe } from '../../lib/live.ts'

export function Profile() {
  const me = useMe(), p = me.profile
  const { register, control, handleSubmit, setValue, watch, reset, formState: { errors: e, isSubmitting, isDirty } } = useForm<z.input<typeof ProfileInput>, unknown, z.output<typeof ProfileInput>>({ resolver: zodResolver(ProfileInput), defaultValues: { ...p, phone: p.phone ?? '', mobilityNeeds: p.mobilityNeeds ?? '', householdSize: p.householdSize ?? 1, homeLocation: p.homeLocation ?? null, contacts: p.contacts ?? [] } })
  const contacts = useFieldArray({ control, name: 'contacts' }), home = watch('homeLocation')
  useEffect(() => { const warn = (ev: BeforeUnloadEvent) => { if (isDirty) ev.preventDefault() }; addEventListener('beforeunload', warn); return () => removeEventListener('beforeunload', warn) }, [isDirty])
  const save = handleSubmit(async (v) => { try { await api('/auth/profile', { body: v }); setLang(v.language); await loadMe(); reset(v); toast('Profile saved') } catch (x) { toastError(x) } })
  return (
    <form noValidate onSubmit={save} className="mx-auto max-w-5xl pt-2">
      <PageHead over="Your profile." title="So help knows who to look for." note={me.email}><Button type="submit" look="solid" busy={isSubmitting} disabled={!isDirty}>Save changes</Button></PageHead>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="About you" bodyClass="grid gap-4">
          <Input label="Full name" autoComplete="name" {...register('fullName')} error={e.fullName && 'Enter your name, 2 to 80 characters'} />
          <Input label="Phone" type="tel" autoComplete="tel" {...register('phone')} error={e.phone?.message} />
          <div className="grid grid-cols-2 gap-4"><Select label="Language" {...register('language')}><option value="en">English</option><option value="hi">हिन्दी</option><option value="mr">मराठी</option></Select><Input label="People at home" type="number" min={1} max={30} inputMode="numeric" {...register('householdSize', { valueAsNumber: true })} error={e.householdSize && 'Enter 1 to 30'} /></div>
          <Textarea label="Mobility or medical needs" hint="Shown to officers with your reports. Optional." maxLength={300} {...register('mobilityNeeds')} error={e.mobilityNeeds?.message} />
        </Panel>
        <Panel title="Home" aside={home && <Button size="sm" look="ghost" onClick={() => setValue('homeLocation', null, { shouldDirty: true })}>Remove</Button>}>
          <Controller control={control} name="homeLocation" render={({ field }) => <><OpsMap label="Tap the map to set your home" className="h-56 rounded-md" pin={field.value ?? null} center={field.value ? [field.value.lat, field.value.lng] : undefined} onMapClick={(v) => field.onChange(v)} onPin={(v) => field.onChange(v)} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="flex max-w-[38ch] items-start gap-2 text-[13px] text-dim"><House className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />{field.value ? 'Local advisories within 3 km reach you.' : 'Tap the map to set home. Local advisories within 3 km then reach you.'}</p>
              <Button size="sm" icon={LocateFixed} onClick={() => navigator.geolocation?.getCurrentPosition((g) => field.onChange({ lat: +g.coords.latitude.toFixed(6), lng: +g.coords.longitude.toFixed(6) }), () => toast('Your location is not available. Tap the map instead.', 'error'), { timeout: 12_000 })}>I am home now</Button></div></>} />
        </Panel>
        <Panel title="Emergency contacts" className="lg:col-span-2" aside={<Button size="sm" icon={Plus} disabled={contacts.fields.length >= 5} onClick={() => contacts.append({ name: '', phone: '', relation: '' })}>Add contact</Button>}>
          {contacts.fields.length === 0 ? <p className="text-dim">Add up to five people. If the network fails you can text them your SOS in one tap.</p> : (
            <ul className="grid gap-4">{contacts.fields.map((f, i) => <li key={f.id} className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]"><Input label="Name" {...register(`contacts.${i}.name`)} error={e.contacts?.[i]?.name && 'Enter a name'} /><Input label="Phone" type="tel" {...register(`contacts.${i}.phone`)} error={e.contacts?.[i]?.phone?.message} /><Input label="Relation" {...register(`contacts.${i}.relation`)} /><IconButton label={`Remove contact ${i + 1}`} icon={Trash2} onClick={() => contacts.remove(i)} className="sm:mt-6" /></li>)}</ul>
          )}
        </Panel>
      </div>
      <Button look="ghost" icon={LogOut} className="mt-6 lg:hidden" onClick={() => void signOut()}>Sign out</Button>
    </form>
  )
}

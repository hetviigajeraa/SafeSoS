import type { Person, PersonAccess } from '@safesos/shared'
import type { z } from 'zod'
import { actorOf, type User } from '../middleware/auth.ts'
import { HttpError, notFound } from '../utils/http.ts'
import { audit, type Services } from './context.ts'

/** Accounts, what each may open, and the crew records a person can be linked to. Administrators only. */
export async function listPeople(s: Services) {
  const [people, crew, teams] = await Promise.all([
    s.db.query<Person>(`select u.id, u.email, p.full_name "fullName", array(select role from user_roles where user_id=u.id order by role) roles,
        (select jurisdiction from user_roles where user_id=u.id and role='AUTHORITY') jurisdiction,
        (select json_build_object('id', r.id, 'name', r.name, 'role', r.role, 'team', t.name) from responders r left join response_teams t on t.id=r.team_id where r.user_id=u.id) responder
      from auth.users u join profiles p on p.id=u.id order by p.full_name, u.email limit 500`),
    s.db.query(`select r.id, r.name, r.role, t.name team, r.is_simulated "isSimulated" from responders r left join response_teams t on t.id=r.team_id where r.user_id is null order by r.name`),
    s.db.query('select id, name, kind from response_teams order by name'),
  ])
  return { people, crew, teams }
}

/**
 * Sets authority and responder access for one account. Roles are read from the database on every request, so a
 * change counts at once. The administrator role itself is granted only from the command line.
 */
export async function setAccess(s: Services, admin: User, userId: string, i: z.output<typeof PersonAccess>) {
  if (userId === admin.id) throw new HttpError(409, 'OWN_ACCESS', 'You cannot change your own access.')
  await s.db.tx(async (q) => {
    const [who] = await q.query<{ id: string }>('select id from profiles where id=$1 for update', [userId])
    if (!who) throw notFound('That account')
    const before = (await q.query<{ role: string }>('select role from user_roles where user_id=$1 order by role', [userId])).map((r) => r.role)
    if (before.includes('ADMIN')) throw new HttpError(409, 'ADMIN_ACCOUNT', 'Administrator accounts are changed from the command line only.')

    if (i.authority) await q.query(`insert into user_roles(user_id, role, jurisdiction) values ($1,'AUTHORITY',$2) on conflict (user_id, role) do update set jurisdiction=excluded.jurisdiction`, [userId, i.jurisdiction])
    else await q.query(`delete from user_roles where user_id=$1 and role='AUTHORITY'`, [userId])

    const [now] = await q.query<{ id: string; name: string; availability: string }>('select id, name, availability from responders where user_id=$1 for update', [userId])
    const keep = !!now && !!i.responder && 'id' in i.responder && i.responder.id === now.id
    if (now && !keep) {
      if (now.availability === 'assigned') throw new HttpError(409, 'RESPONDER_BUSY', `${now.name} has an active assignment. Finish it first.`)
      // Nobody carries this record now, so a real one must not be offered for dispatch.
      await q.query(`update responders set user_id=null, availability=case when is_simulated then availability else 'off_duty' end where id=$1`, [now.id])
    }
    let responderId: string | null = keep ? now.id : null
    if (i.responder && !keep) {
      if ('id' in i.responder) {
        const [r] = await q.query<{ user_id: string | null }>('select user_id from responders where id=$1 for update', [i.responder.id])
        if (!r) throw notFound('That responder')
        if (r.user_id) throw new HttpError(409, 'RESPONDER_TAKEN', 'That responder is already linked to another account.')
        await q.query('update responders set user_id=$2 where id=$1', [i.responder.id, userId])
        responderId = i.responder.id
      } else {
        const [team] = await q.query('select id from response_teams where id=$1', [i.responder.teamId])
        if (!team) throw notFound('That team')
        // Starts off duty: the person goes on duty and shares a position from their own device.
        responderId = (await q.query<{ id: string }>(`insert into responders(user_id, name, role, team_id, availability) values ($1,$2,$3,$4,'off_duty') returning id`, [userId, i.responder.name, i.responder.role, i.responder.teamId]))[0].id
      }
    }
    if (i.responder) await q.query(`insert into user_roles(user_id, role) values ($1,'RESPONDER') on conflict (user_id, role) do nothing`, [userId])
    else await q.query(`delete from user_roles where user_id=$1 and role='RESPONDER'`, [userId])
    await audit(q, actorOf(admin), 'access.changed', 'user', userId, { before, authority: i.authority, jurisdiction: i.authority ? i.jurisdiction : null, responderId })
  })
  await s.bus.emit('responder.updated', { to: 'staff' }, {})
}

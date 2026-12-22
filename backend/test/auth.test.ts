import { describe, expect, it } from 'vitest';
import { ADMIN, api, bearer, DEMO, login, newCustomer } from './helpers.js';

describe('sign-up and sign-in', () => {
  it('registers a customer and returns a token', async () => {
    const res = await api()
      .post('/api/auth/register')
      .send({ name: '  Jana Neu  ', email: 'Jana.Neu@Example.com', password: 'secret123' })
      .expect(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ name: 'Jana Neu', email: 'jana.neu@example.com', role: 'USER' });
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('refuses a second account with the same email, in any letter case', async () => {
    const res = await api()
      .post('/api/auth/register')
      .send({ name: 'Copy', email: 'JANA.NEU@example.com', password: 'secret123' })
      .expect(409);
    expect(res.body.message).toBe('An account with this email already exists');
  });

  it('explains every invalid field, in German when asked', async () => {
    const res = await api()
      .post('/api/auth/register')
      .set('Accept-Language', 'de-DE,de;q=0.9')
      .send({ name: ' ', email: 'not-an-email', password: '123' })
      .expect(400);
    expect(res.body.message).toContain('Name darf nicht leer sein');
    expect(res.body.message).toContain('E-Mail muss eine gültige E-Mail-Adresse sein');
    expect(res.body.message).toContain('Passwort muss mindestens 6 Zeichen lang sein');
    expect(res.body).toMatchObject({ status: 400, timestamp: expect.any(String) });
  });

  it('signs in the seeded accounts and rejects a wrong password', async () => {
    expect(await login(DEMO)).toEqual(expect.any(String));
    const res = await api()
      .post('/api/auth/login')
      .send({ ...ADMIN, password: 'wrong' })
      .expect(401);
    expect(res.body.message).toBe('Incorrect email or password');
  });

  it('answers 400 for broken JSON', async () => {
    const res = await api()
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);
    expect(res.body.message).toBe('Malformed request');
  });
});

describe('the signed-in user', () => {
  it('needs a valid token', async () => {
    const res = await api().get('/api/auth/me').expect(401);
    expect(res.body.message).toBe('Please sign in to continue');
    await api().get('/api/auth/me').set(bearer('not.a.token')).expect(401);
  });

  it('can rename and change the password', async () => {
    const me = await newCustomer();
    const renamed = await api().put('/api/users/me').set(bearer(me.token)).send({ name: 'Neuer Name' }).expect(200);
    expect(renamed.body.name).toBe('Neuer Name');

    const wrong = await api()
      .put('/api/users/me/password')
      .set(bearer(me.token))
      .send({ currentPassword: 'nope', newPassword: 'another123' })
      .expect(400);
    expect(wrong.body.message).toBe('Your current password is incorrect');

    await api()
      .put('/api/users/me/password')
      .set(bearer(me.token))
      .send({ currentPassword: 'secret123', newPassword: 'another123' })
      .expect(204);
    await login({ email: me.email, password: 'another123' });
  });
});

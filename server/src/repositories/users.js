import { databaseOperation } from '../errors/database-error.js';
import { email, objectId, userInput } from './validation.js';

/** @param {import('../models/index.js').User & { _id: import('mongoose').Types.ObjectId }} user */
function publicUser(user) {
  return {
    id: user._id.toString(),
    displayName: user.displayName,
    email: user.email,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/** @param {ReturnType<typeof import('../models/index.js').createModels>['User']} User */
export function createUserRepository(User) {
  return {
    /** @param {import('zod').input<typeof userInput>} input */
    create(input) {
      return databaseOperation(async () =>
        publicUser(await User.create(userInput.parse(input))),
      );
    },
    /** @param {string} id */
    findById(id) {
      return databaseOperation(async () => {
        const user = await User.findById(objectId.parse(id)).exec();
        return user ? publicUser(user) : null;
      });
    },
    /** @param {string} address */
    findByEmail(address) {
      return databaseOperation(async () => {
        const user = await User.findOne({ email: email.parse(address) }).exec();
        return user ? publicUser(user) : null;
      });
    },
    // Authentication services must keep this result out of HTTP responses and logs.
    /** @param {string} address */
    findCredentialsByEmail(address) {
      return databaseOperation(async () => {
        const user = await User.findOne({ email: email.parse(address) })
          .select('+passwordHash')
          .exec();
        return user
          ? { ...publicUser(user), passwordHash: user.passwordHash }
          : null;
      });
    },
  };
}

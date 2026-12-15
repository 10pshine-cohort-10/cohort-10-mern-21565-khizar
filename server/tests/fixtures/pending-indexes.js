import mongoose from 'mongoose';

// Hold index creation until SIGTERM cancels it, avoiding a timing-dependent race.
/** @returns {Promise<never>} */
mongoose.Model.createIndexes = function () {
  return new Promise((_resolve, reject) => {
    process.once('SIGTERM', () =>
      reject(new Error('Index creation cancelled')),
    );
    process.send?.('indexes_pending');
  });
};

const AppError = require("./AppError");

exports.checkPendingApproval = async (prisma, entityType, entityId) => {
  const pending = await prisma.approvalRequest.findFirst({
    where: {
      entityType,
      entityId: parseInt(entityId),
      status: "PENDING",
    },
  });

  if (pending) {
    throw new AppError(`A pending approval request already exists for this ${entityType.toLowerCase()}. Please wait for it to be resolved.`, 400);
  }
};
